import {
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  DomainEvent,
  type DomainEventName,
  type PaymentExpiredEvent,
  type PaymentFailedEvent,
  type PaymentSucceededEvent,
} from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CodProvider } from './cod.provider';
import {
  PaymentDto,
  RetryPaymentResponseDto,
  VnpayIpnResponseDto,
  VnpayReturnResponseDto,
} from './dto/payment.dto';
import type { VerifyCallbackResult } from './payment-provider.interface';
import { describeVnpayFailure } from './vnpay-messages';
import { VnpayProvider } from './vnpay.provider';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPIRATION_INTERVAL_MS = 60_000;
const RECONCILE_BATCH_SIZE = 50;
/**
 * Listener cập nhật đơn chạy sau khi transaction commit, nên ngay sau một IPN
 * thành công đơn có thể còn ở PENDING_PAYMENT trong vài trăm ms. Chỉ coi đơn là
 * kẹt (và phát lại event) khi đã quá mốc này, tránh gửi trùng thông báo cho
 * khách khi VNPay bắn nhiều IPN song song.
 */
const STUCK_ORDER_GRACE_MS = 60_000;
/** `vnp_TransactionStatus` của querydr mà hệ thống tự ghi nhận được. */
const VNPAY_TXN_SUCCESS = '00';
const VNPAY_TXN_FAILED = '02';

/** Lần thanh toán đã đóng mà chưa ghi nhận tiền của khách. */
const CLOSED_UNPAID_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.FAILED,
  PaymentStatus.EXPIRED,
  PaymentStatus.CANCELLED,
]);

const PAYMENT_SELECT = {
  id: true,
  orderId: true,
  method: true,
  amount: true,
  status: true,
  providerTxnId: true,
  expiresAt: true,
  paidAt: true,
  createdAt: true,
} satisfies Prisma.PaymentSelect;

/** Kết quả xử lý một IPN: phản hồi cho VNPay và event phát sau khi commit. */
interface IpnOutcome {
  rsp: VnpayIpnResponseDto;
  eventName?: DomainEventName;
  eventPayload?: PaymentSucceededEvent | PaymentFailedEvent;
}

/** Kết quả giao dịch VNPay đã kiểm chữ ký, từ IPN hoặc từ querydr. */
interface VnpaySettlement {
  success: boolean;
  /** Số tiền VNPay báo về, đã nhân 100 theo đặc tả. */
  amount: number | undefined;
  transactionNo?: string;
  responseCode?: string;
  /** Lý do ghi vào event `payment.failed` khi giao dịch thất bại. */
  failureReason: string | null;
  payload: Prisma.InputJsonValue;
}

/**
 * Kết quả đối soát một payment bằng querydr. `unavailable`: không hỏi được VNPay (lỗi
 * mạng, VNPay trả mã lỗi), khác với `unchanged` là VNPay có trả lời nhưng chưa có gì để
 * ghi nhận.
 */
export type VnpaySyncResult = 'paid' | 'failed' | 'unchanged' | 'unavailable';

export interface CreateInitialPaymentInput {
  orderId: string;
  orderCode: string;
  amount: number;
  method: PaymentMethod;
  clientIp: string;
}

@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly expiresMinutes: number;
  private readonly nodeEnv: string;
  private readonly inFlightExpirations = new Set<string>();
  private expirationTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
    private readonly codProvider: CodProvider,
    private readonly vnpayProvider: VnpayProvider,
  ) {
    this.expiresMinutes = config.get<number>('PAYMENT_EXPIRES_MINUTES', 15);
    this.nodeEnv =
      config.get<string>('NODE_ENV') ?? process.env.NODE_ENV ?? 'development';
  }

  onModuleInit(): void {
    if (this.nodeEnv === 'test') {
      return;
    }

    this.expirationTimer = setInterval(() => {
      void this.expirePendingPayments().catch((err: unknown) => {
        this.logger.error(
          `Payment expiration job failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
      // Đối soát đơn đã nhận tiền nhưng chưa chuyển trạng thái (listener lỗi).
      void this.reconcilePaidOrders().catch((err: unknown) => {
        this.logger.error(
          `Paid order reconciliation failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }, EXPIRATION_INTERVAL_MS);
    this.expirationTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.expirationTimer) {
      clearInterval(this.expirationTimer);
      this.expirationTimer = null;
    }
  }

  async createInitialPayment(
    tx: Prisma.TransactionClient,
    input: CreateInitialPaymentInput,
  ): Promise<{ payment: PaymentDto; paymentUrl: string | null }> {
    const now = new Date();
    const expiresAt =
      input.method === PaymentMethod.VNPAY
        ? new Date(now.getTime() + this.expiresMinutes * 60_000)
        : null;

    const payment = await tx.payment.create({
      data: {
        orderId: input.orderId,
        method: input.method,
        amount: input.amount,
        status: PaymentStatus.PENDING,
        expiresAt,
        // Trùng `vnp_CreateDate` của URL thanh toán: querydr cần gửi lại giá trị này.
        createdAt: now,
      },
      select: PAYMENT_SELECT,
    });

    const paymentUrl =
      input.method === PaymentMethod.VNPAY
        ? this.vnpayProvider.createPaymentUrl({
            paymentId: payment.id,
            orderId: input.orderId,
            orderCode: input.orderCode,
            amount: input.amount,
            clientIp: input.clientIp,
            createdAt: now,
            expiresAt: expiresAt!,
          })
        : this.codProvider.createPaymentUrl({
            paymentId: payment.id,
            orderId: input.orderId,
            orderCode: input.orderCode,
            amount: input.amount,
            clientIp: input.clientIp,
            createdAt: now,
            expiresAt: now,
          });

    return { payment, paymentUrl };
  }

  async getOrderPayment(userId: string, orderId: string): Promise<PaymentDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId: userId },
      select: {
        id: true,
        payments: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: PAYMENT_SELECT,
        },
      },
    });

    if (!order) {
      throw new AppException(
        ErrorCode.ORDER_NOT_FOUND,
        'Không tìm thấy đơn hàng',
        HttpStatus.NOT_FOUND,
      );
    }

    const latest = order.payments[0];
    if (!latest) {
      throw new AppException(
        ErrorCode.PAYMENT_NOT_FOUND,
        'Không tìm thấy thông tin thanh toán cho đơn hàng',
        HttpStatus.NOT_FOUND,
      );
    }

    return latest;
  }

  async retryPayment(
    userId: string,
    orderId: string,
    clientIp: string,
  ): Promise<RetryPaymentResponseDto> {
    const now = new Date();

    const { orderCode, expiresAt, payment } = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;

        const order = await tx.order.findFirst({
          where: { id: orderId, customerId: userId },
          select: {
            id: true,
            code: true,
            status: true,
            paymentMethod: true,
            total: true,
            payments: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: {
                id: true,
                status: true,
                expiresAt: true,
              },
            },
          },
        });

        if (!order) {
          throw new AppException(
            ErrorCode.ORDER_NOT_FOUND,
            'Không tìm thấy đơn hàng',
            HttpStatus.NOT_FOUND,
          );
        }

        if (order.paymentMethod !== PaymentMethod.VNPAY) {
          throw new AppException(
            ErrorCode.PAYMENT_METHOD_NOT_ONLINE,
            'Đơn hàng không sử dụng phương thức thanh toán trực tuyến',
            HttpStatus.CONFLICT,
          );
        }

        if (order.payments.some((p) => p.status === PaymentStatus.PAID)) {
          throw new AppException(
            ErrorCode.ORDER_ALREADY_PAID,
            'Đơn hàng đã được thanh toán',
            HttpStatus.CONFLICT,
          );
        }

        const latestExpiresAt =
          order.payments.find((p) => p.expiresAt !== null)?.expiresAt ?? null;
        if (
          order.status !== OrderStatus.PENDING_PAYMENT ||
          !latestExpiresAt ||
          latestExpiresAt.getTime() <= now.getTime()
        ) {
          throw new AppException(
            ErrorCode.PAYMENT_EXPIRED,
            'Thời hạn thanh toán của đơn hàng đã hết',
            HttpStatus.CONFLICT,
          );
        }

        await tx.payment.updateMany({
          where: { orderId: order.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.FAILED },
        });

        const createdPayment = await tx.payment.create({
          data: {
            orderId: order.id,
            method: PaymentMethod.VNPAY,
            amount: order.total,
            status: PaymentStatus.PENDING,
            expiresAt: latestExpiresAt,
            createdAt: now,
          },
          select: PAYMENT_SELECT,
        });

        return {
          orderCode: order.code,
          expiresAt: latestExpiresAt,
          payment: createdPayment,
        };
      },
    );

    const paymentUrl = this.vnpayProvider.createPaymentUrl({
      paymentId: payment.id,
      orderId,
      orderCode,
      amount: payment.amount,
      clientIp,
      createdAt: now,
      expiresAt,
    });

    return { payment, paymentUrl };
  }

  async handleVnpayIpn(
    query: Record<string, unknown>,
  ): Promise<VnpayIpnResponseDto> {
    try {
      const verified = this.vnpayProvider.verifyCallback(query);
      if (!verified.valid) {
        return { RspCode: '97', Message: 'Invalid Checksum' };
      }

      if (!verified.paymentId || !UUID_REGEX.test(verified.paymentId)) {
        return { RspCode: '01', Message: 'Order not found' };
      }

      const paymentRef = await this.prisma.payment.findUnique({
        where: { id: verified.paymentId },
        select: { id: true, orderId: true },
      });
      if (!paymentRef) {
        return { RspCode: '01', Message: 'Order not found' };
      }

      const isSuccess =
        verified.responseCode === '00' &&
        (verified.transactionStatus === undefined ||
          verified.transactionStatus === '00');

      const outcome = await this.settleVnpayPayment(paymentRef, {
        success: isSuccess,
        amount: verified.amount,
        transactionNo: verified.transactionNo,
        responseCode: verified.responseCode,
        failureReason: describeVnpayFailure(verified.responseCode),
        payload: query as Prisma.InputJsonValue,
      });
      return outcome.rsp;
    } catch (error) {
      this.logger.error(
        `VNPay IPN processing failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { RspCode: '99', Message: 'Unknown error' };
    }
  }

  /**
   * Ghi nhận kết quả giao dịch VNPay vào payment, dùng chung cho IPN và querydr.
   * Khóa dòng đơn hàng và chỉ đổi payment còn đúng trạng thái đã đọc, nên IPN,
   * querydr và job hết hạn chạy song song vẫn chỉ có một bên ghi nhận và phát event.
   */
  private async settleVnpayPayment(
    paymentRef: { id: string; orderId: string },
    settlement: VnpaySettlement,
  ): Promise<IpnOutcome> {
    const txOutcome = await this.prisma.$transaction(
      async (tx): Promise<IpnOutcome> => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${paymentRef.orderId}::uuid FOR UPDATE`;

        const payment = await tx.payment.findUnique({
          where: { id: paymentRef.id },
          select: {
            id: true,
            orderId: true,
            amount: true,
            status: true,
            paidAt: true,
            order: {
              select: {
                code: true,
                customerId: true,
                status: true,
                payments: { select: { id: true, status: true } },
              },
            },
          },
        });

        if (!payment) {
          return { rsp: { RspCode: '01', Message: 'Order not found' } };
        }

        if (settlement.amount !== payment.amount * 100) {
          return { rsp: { RspCode: '04', Message: 'Invalid amount' } };
        }

        if (payment.status !== PaymentStatus.PENDING) {
          return this.resolveLateIpn(tx, payment, settlement.success, {
            transactionNo: settlement.transactionNo,
            responseCode: settlement.responseCode,
            payload: settlement.payload,
          });
        }

        if (settlement.success) {
          const txnNo =
            settlement.transactionNo && settlement.transactionNo !== '0'
              ? settlement.transactionNo
              : null;
          const paidAt = new Date();

          const result = await tx.payment.updateMany({
            where: { id: payment.id, status: PaymentStatus.PENDING },
            data: {
              status: PaymentStatus.PAID,
              providerTxnId: txnNo,
              providerPayload: settlement.payload,
              paidAt,
            },
          });

          if (result.count === 0) {
            return {
              rsp: { RspCode: '02', Message: 'Order already confirmed' },
            };
          }

          return {
            rsp: { RspCode: '00', Message: 'Confirm Success' },
            eventName: DomainEvent.PAYMENT_SUCCEEDED,
            eventPayload: {
              paymentId: payment.id,
              orderId: payment.orderId,
              orderCode: payment.order.code,
              customerId: payment.order.customerId,
              amount: payment.amount,
            },
          };
        }

        const failedResult = await tx.payment.updateMany({
          where: { id: payment.id, status: PaymentStatus.PENDING },
          data: {
            status: PaymentStatus.FAILED,
            providerPayload: settlement.payload,
          },
        });

        if (failedResult.count === 0) {
          return {
            rsp: { RspCode: '02', Message: 'Order already confirmed' },
          };
        }

        return {
          rsp: { RspCode: '00', Message: 'Confirm Success' },
          eventName: DomainEvent.PAYMENT_FAILED,
          eventPayload: {
            paymentId: payment.id,
            orderId: payment.orderId,
            orderCode: payment.order.code,
            customerId: payment.order.customerId,
            reason: settlement.failureReason,
          },
        };
      },
    );

    if (txOutcome.eventName && txOutcome.eventPayload) {
      // Giao dịch đã ghi vào database. Listener lỗi (ví dụ cập nhật trạng thái
      // đơn) chỉ được log lại: nếu ném ra ngoài, IPN trả 99, VNPay gửi lại và
      // lần sau payment không còn PENDING nên đơn kẹt ở PENDING_PAYMENT.
      // Job reconcilePaidOrders() ở dưới sẽ phát lại event cho các đơn như vậy.
      await this.emitSafely(txOutcome.eventName, txOutcome.eventPayload);
    }

    return txOutcome;
  }

  /**
   * Xử lý IPN đến khi payment KHÔNG còn PENDING.
   *
   * - Doc 03 mục 6.10: payment đã PAID thì trả thành công mà không làm gì thêm
   *   (idempotent) — trước đây trả `02` nên VNPay coi là lỗi đối soát.
   * - Nếu VNPay báo thành công cho payment đã EXPIRED/FAILED/CANCELLED thì tiền
   *   của khách đã bị trừ thật. Không được bỏ qua: ghi nhận giao dịch rồi tùy
   *   trạng thái đơn mà chuyển sang PAID (đơn còn chờ thanh toán) hoặc
   *   REFUND_PENDING (đơn đã hủy, hoặc đơn đã trả tiền bằng lần thanh toán khác).
   */
  private async resolveLateIpn(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      orderId: string;
      amount: number;
      status: PaymentStatus;
      paidAt: Date | null;
      order: {
        code: string;
        customerId: string;
        status: OrderStatus;
        payments: Array<{ id: string; status: PaymentStatus }>;
      };
    },
    isSuccess: boolean,
    vnpay: {
      transactionNo?: string;
      responseCode?: string;
      payload: Prisma.InputJsonValue;
    },
  ): Promise<IpnOutcome> {
    const alreadySettled =
      payment.status === PaymentStatus.PAID ||
      payment.status === PaymentStatus.REFUND_PENDING ||
      payment.status === PaymentStatus.REFUNDED;

    if (alreadySettled) {
      if (!isSuccess) {
        // VNPay báo thất bại cho giao dịch đã ghi nhận thành công: không sửa gì.
        return { rsp: { RspCode: '02', Message: 'Order already confirmed' } };
      }

      // Idempotent. Nếu đơn vẫn kẹt ở PENDING_PAYMENT (listener lỗi ở lần IPN
      // trước) thì phát lại event để đơn được chuyển sang PROCESSING. Các IPN
      // song song của cùng một giao dịch vừa ghi nhận không tính là kẹt.
      if (
        payment.status === PaymentStatus.PAID &&
        payment.order.status === OrderStatus.PENDING_PAYMENT &&
        isStuckSince(payment.paidAt)
      ) {
        return {
          rsp: { RspCode: '00', Message: 'Confirm Success' },
          eventName: DomainEvent.PAYMENT_SUCCEEDED,
          eventPayload: {
            paymentId: payment.id,
            orderId: payment.orderId,
            orderCode: payment.order.code,
            customerId: payment.order.customerId,
            amount: payment.amount,
          },
        };
      }

      return { rsp: { RspCode: '00', Message: 'Confirm Success' } };
    }

    if (!isSuccess) {
      // Payment đã kết thúc (EXPIRED/FAILED/CANCELLED) và VNPay cũng báo thất bại.
      return { rsp: { RspCode: '02', Message: 'Order already confirmed' } };
    }

    const paidElsewhere = payment.order.payments.some(
      (p) =>
        p.id !== payment.id &&
        (p.status === PaymentStatus.PAID ||
          p.status === PaymentStatus.REFUND_PENDING ||
          p.status === PaymentStatus.REFUNDED),
    );
    const orderStillWaiting =
      payment.order.status === OrderStatus.PENDING_PAYMENT;

    // Đơn còn chờ thanh toán và chưa có giao dịch nào thành công: tiền về kịp,
    // ghi nhận PAID. Ngược lại tiền phải hoàn cho khách.
    const nextStatus =
      orderStillWaiting && !paidElsewhere
        ? PaymentStatus.PAID
        : PaymentStatus.REFUND_PENDING;

    const txnNo =
      vnpay.transactionNo && vnpay.transactionNo !== '0'
        ? vnpay.transactionNo
        : null;
    const paidAt = new Date();

    const updated = await tx.payment.updateMany({
      where: { id: payment.id, status: payment.status },
      data: {
        status: nextStatus,
        providerTxnId: txnNo,
        providerPayload: vnpay.payload,
        paidAt,
      },
    });

    if (updated.count === 0) {
      // Một IPN khác vừa xử lý xong giao dịch này.
      return { rsp: { RspCode: '02', Message: 'Order already confirmed' } };
    }

    if (nextStatus === PaymentStatus.PAID) {
      // Khách có thể đã bấm "Thanh toán lại" và sinh một payment PENDING mới.
      // Tiền của lần này đã về nên phải đóng lần đó lại, không để đơn vừa có
      // PAID vừa còn link thanh toán sống (nguy cơ khách bị trừ tiền hai lần).
      const supersededIds = payment.order.payments
        .filter(
          (p) => p.id !== payment.id && p.status === PaymentStatus.PENDING,
        )
        .map((p) => p.id);
      if (supersededIds.length > 0) {
        await tx.payment.updateMany({
          where: { id: { in: supersededIds }, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.FAILED },
        });
      }

      this.logger.warn(
        `IPN thành công đến sau khi payment ${payment.id} ở trạng thái ${payment.status}; đơn còn hạn nên ghi nhận PAID`,
      );
      return {
        rsp: { RspCode: '00', Message: 'Confirm Success' },
        eventName: DomainEvent.PAYMENT_SUCCEEDED,
        eventPayload: {
          paymentId: payment.id,
          orderId: payment.orderId,
          orderCode: payment.order.code,
          customerId: payment.order.customerId,
          amount: payment.amount,
        },
      };
    }

    this.logger.warn(
      `Giao dịch ${payment.id} của đơn ${payment.order.code} đã bị trừ tiền sau khi đơn kết thúc (${payment.order.status}); đánh dấu REFUND_PENDING để Admin hoàn tiền`,
    );
    return {
      rsp: { RspCode: '00', Message: 'Confirm Success' },
      eventName: DomainEvent.PAYMENT_FAILED,
      eventPayload: {
        paymentId: payment.id,
        orderId: payment.orderId,
        orderCode: payment.order.code,
        customerId: payment.order.customerId,
        reason: 'đơn đã kết thúc trước khi tiền về',
        refundPending: true,
      },
    };
  }

  /**
   * Phát event sau khi transaction đã commit. Listener lỗi chỉ được log: nghiệp vụ
   * chính (ghi nhận tiền, hết hạn đơn) đã xong và không được rollback theo.
   */
  private async emitSafely(
    eventName: DomainEventName,
    payload: PaymentSucceededEvent | PaymentFailedEvent | PaymentExpiredEvent,
  ): Promise<void> {
    try {
      await this.events.emitAsync(eventName, payload);
    } catch (error) {
      this.logger.error(
        `Listener của event ${eventName} lỗi: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async verifyVnpayReturn(
    query: Record<string, unknown>,
  ): Promise<VnpayReturnResponseDto> {
    const verified = this.vnpayProvider.verifyCallback(query);
    if (!verified.valid) {
      throw new AppException(
        ErrorCode.INVALID_SIGNATURE,
        'Chữ ký xác thực thanh toán không hợp lệ',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!verified.paymentId || !UUID_REGEX.test(verified.paymentId)) {
      throw new AppException(
        ErrorCode.PAYMENT_NOT_FOUND,
        'Không tìm thấy giao dịch thanh toán',
        HttpStatus.NOT_FOUND,
      );
    }

    const payment = await this.prisma.payment.findUnique({
      where: { id: verified.paymentId },
      select: {
        id: true,
        orderId: true,
        status: true,
        order: { select: { code: true } },
      },
    });

    if (!payment) {
      throw new AppException(
        ErrorCode.PAYMENT_NOT_FOUND,
        'Không tìm thấy giao dịch thanh toán',
        HttpStatus.NOT_FOUND,
      );
    }

    const success =
      verified.responseCode === '00' &&
      (verified.transactionStatus === undefined ||
        verified.transactionStatus === '00');

    // Kết quả chính thức đến qua IPN. IPN không tới được (chạy ở máy local, mạng chập
    // chờn) thì hỏi thẳng VNPay bằng querydr, để trang kết quả thấy đơn đã thanh toán
    // ngay. Khách trả tiền bằng
    // link cũ sau khi đã bấm "Thanh toán lại", hoặc sau khi đơn hết hạn, thì lần thanh
    // toán này đã đóng nhưng tiền vẫn bị trừ: cũng phải hỏi để ghi nhận.
    if (
      payment.status === PaymentStatus.PENDING ||
      (success && CLOSED_UNPAID_STATUSES.has(payment.status))
    ) {
      const synced = await this.syncVnpayPayment(payment.id);
      if (success && synced === 'unavailable') {
        await this.settleFromSignedReturn(payment, verified, query);
      }
    }

    return {
      orderId: payment.orderId,
      orderCode: payment.order.code,
      success,
      message: success ? null : describeVnpayFailure(verified.responseCode),
    };
  }

  /**
   * Ghi nhận thanh toán thành công theo chính URL return, khi IPN chưa tới và querydr
   * cũng không trả lời được (API querydr của sandbox trả mã 99 cho mọi yêu cầu).
   *
   * An toàn ngang IPN: VNPay ký URL return bằng cùng khóa và cùng cách với IPN, chữ ký
   * đã được kiểm ở trên, và `settleVnpayPayment` kiểm tra số tiền, khóa đơn, bỏ qua giao
   * dịch đã ghi nhận. Chỉ nhận kết quả thành công; thất bại thì chờ khách thử lại.
   */
  private async settleFromSignedReturn(
    payment: { id: string; orderId: string },
    verified: VerifyCallbackResult,
    query: Record<string, unknown>,
  ): Promise<void> {
    try {
      const outcome = await this.settleVnpayPayment(payment, {
        success: true,
        amount: verified.amount,
        transactionNo: verified.transactionNo,
        responseCode: verified.responseCode,
        failureReason: null,
        payload: query as Prisma.InputJsonValue,
      });
      this.logger.warn(
        `Payment ${payment.id}: querydr không dùng được, ghi nhận theo URL return có chữ ký (${outcome.rsp.Message})`,
      );
    } catch (error) {
      this.logger.error(
        `Ghi nhận payment ${payment.id} theo URL return lỗi: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Đối soát một payment VNPay chưa ghi nhận tiền bằng API querydr của VNPay, rồi ghi
   * nhận kết quả y như khi nhận IPN. Dùng khi IPN chưa tới: lúc khách quay về
   * từ VNPay và trước khi job hết hạn hủy đơn.
   *
   * Chỉ ghi nhận giao dịch thành công (00) hoặc lỗi (02). Các trạng thái khác
   * (01 chưa xong, 04 giao dịch đảo, 07 nghi gian lận, ...) cần VNPay xử lý tiếp
   * nên giữ nguyên. Không ném lỗi: không hỏi được VNPay thì trả `unavailable`.
   */
  async syncVnpayPayment(paymentId: string): Promise<VnpaySyncResult> {
    if (!this.vnpayProvider.isApiEnabled()) {
      return 'unchanged';
    }

    try {
      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
          id: true,
          orderId: true,
          method: true,
          status: true,
          createdAt: true,
        },
      });
      if (
        !payment ||
        payment.method !== PaymentMethod.VNPAY ||
        (payment.status !== PaymentStatus.PENDING &&
          !CLOSED_UNPAID_STATUSES.has(payment.status))
      ) {
        return 'unchanged';
      }

      const result = await this.vnpayProvider.queryTransaction({
        paymentId: payment.id,
        transactionDate: payment.createdAt,
      });
      if (result.kind === 'error') {
        this.logger.warn(
          `querydr cho payment ${payment.id} lỗi: ${result.reason}`,
        );
        return 'unavailable';
      }
      if (result.kind !== 'found') {
        return 'unchanged';
      }

      const status = result.transactionStatus;
      if (status !== VNPAY_TXN_SUCCESS && status !== VNPAY_TXN_FAILED) {
        return 'unchanged';
      }

      const outcome = await this.settleVnpayPayment(payment, {
        success: status === VNPAY_TXN_SUCCESS,
        amount: result.amount,
        transactionNo: result.transactionNo,
        failureReason: `Trạng thái giao dịch VNPay ${status}`,
        payload: result.payload,
      });
      if (outcome.rsp.RspCode === '04') {
        this.logger.warn(
          `querydr cho payment ${payment.id} báo số tiền ${result.amount ?? '?'} không khớp; bỏ qua`,
        );
      }

      if (outcome.eventName === DomainEvent.PAYMENT_SUCCEEDED) {
        this.logger.log(`Payment ${payment.id} được ghi nhận PAID qua querydr`);
        return 'paid';
      }
      return outcome.eventName === DomainEvent.PAYMENT_FAILED
        ? 'failed'
        : 'unchanged';
    } catch (error) {
      this.logger.warn(
        `Đối soát querydr cho payment ${paymentId} lỗi: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 'unchanged';
    }
  }

  /**
   * Trước khi hủy một đơn quá hạn, hỏi VNPay xem khách đã trả tiền chưa: IPN có
   * thể chưa tới. Đã trả thì payment được ghi nhận PAID và đơn không bị hủy.
   */
  private async paidAtVnpayBeforeExpiry(orderId: string): Promise<boolean> {
    if (!this.vnpayProvider.isApiEnabled()) {
      return false;
    }

    const pending = await this.prisma.payment.findMany({
      where: {
        orderId,
        method: PaymentMethod.VNPAY,
        status: PaymentStatus.PENDING,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    for (const payment of pending) {
      if ((await this.syncVnpayPayment(payment.id)) === 'paid') {
        return true;
      }
    }
    return false;
  }

  /**
   * Đối soát các đơn đã có giao dịch PAID nhưng vẫn kẹt ở PENDING_PAYMENT: xảy ra
   * khi listener của `payment.succeeded` lỗi ở lần IPN đầu (VNPay gửi lại thì
   * payment không còn PENDING nữa). Phát lại event; listener chỉ cập nhật đơn còn
   * ở PENDING_PAYMENT nên chạy lại nhiều lần vẫn an toàn.
   *
   * Trả về số đơn đã phát lại event trong lần chạy này.
   */
  async reconcilePaidOrders(limit = RECONCILE_BATCH_SIZE): Promise<number> {
    const stuck = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.PENDING_PAYMENT,
        payments: {
          some: {
            status: PaymentStatus.PAID,
            OR: [
              { paidAt: null },
              { paidAt: { lte: new Date(Date.now() - STUCK_ORDER_GRACE_MS) } },
            ],
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: {
        id: true,
        code: true,
        customerId: true,
        payments: {
          where: { status: PaymentStatus.PAID },
          orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { id: true, amount: true },
        },
      },
    });

    let healed = 0;
    for (const order of stuck) {
      const payment = order.payments[0];
      if (!payment) {
        continue;
      }
      this.logger.warn(
        `Đơn ${order.code} đã thanh toán nhưng còn ở PENDING_PAYMENT; phát lại payment.succeeded`,
      );
      await this.emitSafely(DomainEvent.PAYMENT_SUCCEEDED, {
        paymentId: payment.id,
        orderId: order.id,
        orderCode: order.code,
        customerId: order.customerId,
        amount: payment.amount,
      });
      healed += 1;
    }

    return healed;
  }

  /**
   * Đánh dấu hết hạn các đơn VNPay quá hạn thanh toán và phát sự kiện hủy đơn/hoàn kho.
   * Đơn nào VNPay (querydr) xác nhận đã thanh toán thì được ghi nhận PAID thay vì hủy.
   * Trả về số đơn đã được xử lý hết hạn trong lần chạy này.
   */
  async expirePendingPayments(now = new Date()): Promise<number> {
    const candidates = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.PENDING_PAYMENT,
        paymentMethod: PaymentMethod.VNPAY,
        payments: {
          none: { status: PaymentStatus.PAID },
          some: {
            expiresAt: { lte: now },
          },
        },
      },
      select: { id: true },
    });

    let expiredCount = 0;

    for (const candidate of candidates) {
      if (this.inFlightExpirations.has(candidate.id)) {
        continue;
      }
      this.inFlightExpirations.add(candidate.id);
      try {
        if (await this.paidAtVnpayBeforeExpiry(candidate.id)) {
          continue;
        }

        const expiredOrder = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM orders WHERE id = ${candidate.id}::uuid FOR UPDATE`;

          const order = await tx.order.findUnique({
            where: { id: candidate.id },
            select: {
              id: true,
              code: true,
              customerId: true,
              status: true,
              payments: {
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                select: {
                  id: true,
                  status: true,
                  expiresAt: true,
                },
              },
            },
          });

          if (
            !order ||
            order.status !== OrderStatus.PENDING_PAYMENT ||
            order.payments.some((p) => p.status === PaymentStatus.PAID)
          ) {
            return null;
          }

          const latestPayment = order.payments[0];
          if (
            !latestPayment ||
            !latestPayment.expiresAt ||
            latestPayment.expiresAt.getTime() > now.getTime()
          ) {
            return null;
          }

          const updatedPending = await tx.payment.updateMany({
            where: {
              orderId: order.id,
              status: PaymentStatus.PENDING,
            },
            data: {
              status: PaymentStatus.EXPIRED,
            },
          });

          const alreadyClosed =
            latestPayment.status === PaymentStatus.FAILED ||
            latestPayment.status === PaymentStatus.EXPIRED ||
            latestPayment.status === PaymentStatus.CANCELLED;
          if (updatedPending.count === 0 && !alreadyClosed) {
            return null;
          }

          return {
            paymentId: latestPayment.id,
            orderId: order.id,
            orderCode: order.code,
            customerId: order.customerId,
          };
        });

        if (expiredOrder) {
          expiredCount += 1;
          await this.emitSafely(DomainEvent.PAYMENT_EXPIRED, expiredOrder);
        }
      } finally {
        this.inFlightExpirations.delete(candidate.id);
      }
    }

    return expiredCount;
  }
}

/** Đơn chỉ được coi là kẹt khi mốc thanh toán đã quá thời gian ân hạn. */
function isStuckSince(paidAt: Date | null): boolean {
  if (!paidAt) {
    return true;
  }
  return Date.now() - paidAt.getTime() >= STUCK_ORDER_GRACE_MS;
}
