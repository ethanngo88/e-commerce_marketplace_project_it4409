import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  DomainEvent,
  type PaymentRefundedEvent,
} from '../../common/events/domain-events';
import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RefundMethod,
  RefundStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { summarizeRefund } from './refund.helpers';
import {
  VNPAY_REFUND_TIMEOUT_MS,
  VnpayProvider,
  type VnpayRefundResult,
} from './vnpay.provider';

const MESSAGE_MAX_LENGTH = 500;
/**
 * Trong khoảng này yêu cầu có thể vẫn đang chờ VNPay trả lời, Admin chưa được tự kết
 * luận: kết luận "chưa hoàn" rồi VNPay mới báo đã nhận thì lần hoàn sau sẽ bị trùng.
 */
const REFUND_IN_FLIGHT_MS = VNPAY_REFUND_TIMEOUT_MS + 10_000;

const REFUND_CONTEXT_SELECT = {
  id: true,
  orderId: true,
  method: true,
  amount: true,
  status: true,
  providerTxnId: true,
  paidAt: true,
  createdAt: true,
  refunds: { select: { amount: true, status: true } },
  order: {
    select: {
      code: true,
      customerId: true,
      sellerOrders: { select: { status: true, total: true } },
      payments: { select: { id: true, status: true, paidAt: true } },
    },
  },
} satisfies Prisma.PaymentSelect;

type RefundContext = Prisma.PaymentGetPayload<{
  select: typeof REFUND_CONTEXT_SELECT;
}>;

/** Kết luận cho một lần hoàn đang PENDING. */
interface RefundConclusion {
  succeeded: boolean;
  providerTxnId?: string | null;
  responseCode?: string;
  message?: string | null;
  note?: string;
  payload?: Record<string, string>;
}

/**
 * Hoàn tiền cho khách (doc 04 mục 5.3). Số tiền luôn do server tính từ các kiện đã hủy,
 * không nhận từ client.
 *
 * Nguyên tắc chống hoàn hai lần: ghi một dòng `refunds` PENDING và commit TRƯỚC khi gọi
 * VNPay. Không rõ kết quả thì dòng đó giữ nguyên PENDING và chặn mọi lần hoàn mới (unique
 * index ở database) cho tới khi Admin tra cứu trên cổng VNPay rồi kết luận. Không tự gửi
 * lại: VNPay chỉ cam kết chặn yêu cầu trùng trong 5 phút (mã 94).
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
    private readonly vnpay: VnpayProvider,
  ) {}

  /** Hoàn phần còn thiếu của payment qua API VNPay. */
  async refundViaVnpay(
    adminId: string,
    paymentId: string,
    note?: string,
  ): Promise<void> {
    const ref = await this.findRefundPending(paymentId);
    if (ref.method !== PaymentMethod.VNPAY) {
      throw new AppException(
        ErrorCode.PAYMENT_METHOD_NOT_ONLINE,
        'Giao dịch này không thanh toán qua VNPay, hãy xác nhận hoàn thủ công',
        HttpStatus.CONFLICT,
      );
    }
    if (!this.vnpay.isApiEnabled()) {
      throw new AppException(
        ErrorCode.SERVICE_UNAVAILABLE,
        'Chưa cấu hình VNPAY_TMN_CODE và VNPAY_HASH_SECRET nên không thể hoàn qua VNPay',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const { payment, refund } = await this.withLockedPayment(
      ref,
      async (tx, payment) => {
        assertRefundPending(payment.status);
        assertNoPendingRefund(payment);

        const amount = summarizeRefund(payment).outstandingAmount;
        if (amount <= 0) {
          throw nothingToRefund();
        }
        const created = await tx.refund.create({
          data: {
            paymentId: payment.id,
            adminId,
            method: RefundMethod.VNPAY,
            amount,
            status: RefundStatus.PENDING,
            message: 'Đã gửi yêu cầu, chưa nhận được kết quả từ VNPay',
            note,
          },
          select: { id: true, amount: true },
        });
        return { payment, refund: created };
      },
    );

    const result = await this.vnpay.refundTransaction({
      requestId: refund.id.replace(/-/g, ''),
      paymentId: payment.id,
      amount: refund.amount,
      paymentAmount: payment.amount,
      transactionNo: payment.providerTxnId,
      transactionDate: payment.createdAt,
      createdBy: `admin${adminId.replace(/-/g, '').slice(0, 8)}`,
    });
    await this.recordVnpayResult(ref, refund.id, result);
  }

  /** Admin đã tự chuyển khoản cho khách: ghi nhận phần còn thiếu là đã hoàn. */
  async confirmManualRefund(
    adminId: string,
    paymentId: string,
    note?: string,
  ): Promise<void> {
    const ref = await this.findRefundPending(paymentId);
    const event = await this.withLockedPayment(ref, async (tx, payment) => {
      assertRefundPending(payment.status);
      assertNoPendingRefund(payment);

      const { outstandingAmount, refundedAmount } = summarizeRefund(payment);
      if (outstandingAmount <= 0) {
        // Kiện vừa hủy có giá trị 0đ (được giảm giá hết): không có gì để hoàn.
        await tx.payment.updateMany({
          where: { id: payment.id, status: PaymentStatus.REFUND_PENDING },
          data: {
            status:
              refundedAmount > 0 ? PaymentStatus.REFUNDED : PaymentStatus.PAID,
          },
        });
        return null;
      }

      await tx.refund.create({
        data: {
          paymentId: payment.id,
          adminId,
          method: RefundMethod.MANUAL,
          amount: outstandingAmount,
          status: RefundStatus.SUCCEEDED,
          note,
          completedAt: new Date(),
        },
      });
      await this.closePaymentIfFullyRefunded(tx, payment.id);
      return toRefundedEvent(payment, outstandingAmount, false);
    });

    if (event) {
      this.events.emit(DomainEvent.PAYMENT_REFUNDED, event);
    }
  }

  /**
   * Admin đã tra cứu trên cổng VNPay và kết luận một yêu cầu hoàn chưa rõ kết quả:
   * đã hoàn, hoặc chưa hoàn (khi đó có thể gửi yêu cầu mới).
   */
  async resolvePendingRefund(
    paymentId: string,
    refundId: string,
    succeeded: boolean,
    note?: string,
  ): Promise<void> {
    const refund = await this.prisma.refund.findFirst({
      where: { id: refundId, paymentId },
      select: {
        status: true,
        createdAt: true,
        payment: { select: { id: true, orderId: true } },
      },
    });
    if (!refund) {
      throw new AppException(
        ErrorCode.REFUND_NOT_FOUND,
        'Không tìm thấy yêu cầu hoàn tiền',
        HttpStatus.NOT_FOUND,
      );
    }
    if (
      refund.status === RefundStatus.PENDING &&
      Date.now() - refund.createdAt.getTime() < REFUND_IN_FLIGHT_MS
    ) {
      throw refundInProgress(
        'Yêu cầu vừa được gửi, có thể VNPay chưa trả lời. Vui lòng thử lại sau ít phút.',
      );
    }

    const concluded = await this.concludeRefund(refund.payment, refundId, {
      succeeded,
      message: succeeded
        ? 'Admin xác nhận VNPay đã hoàn tiền'
        : 'Admin xác nhận VNPay chưa hoàn tiền',
      note,
    });
    if (!concluded) {
      throw new AppException(
        ErrorCode.INVALID_STATUS_TRANSITION,
        'Yêu cầu hoàn tiền này đã có kết quả',
        HttpStatus.CONFLICT,
      );
    }
  }

  /** Ghi kết quả VNPay vào yêu cầu hoàn. Chưa rõ kết quả thì giữ PENDING. */
  private async recordVnpayResult(
    ref: { id: string; orderId: string },
    refundId: string,
    result: VnpayRefundResult,
  ): Promise<void> {
    if (result.kind === 'accepted') {
      await this.concludeRefund(ref, refundId, {
        succeeded: true,
        providerTxnId: result.transactionNo ?? null,
        responseCode: result.responseCode,
        message: null,
        payload: result.payload,
      });
      return;
    }

    const reason =
      result.kind === 'disabled' ? 'Chưa cấu hình VNPay' : result.reason;
    this.logger.warn(
      `Hoàn tiền ${refundId} cho payment ${ref.id}: ${result.kind} — ${reason}`,
    );
    if (result.kind === 'rejected') {
      await this.concludeRefund(ref, refundId, {
        succeeded: false,
        responseCode: result.responseCode,
        message: reason,
        payload: result.payload,
      });
      return;
    }

    await this.prisma.refund.updateMany({
      where: { id: refundId, status: RefundStatus.PENDING },
      data: {
        message: truncate(`Chưa rõ kết quả: ${reason}`, MESSAGE_MAX_LENGTH),
        ...(result.kind === 'unknown'
          ? {
              responseCode: result.responseCode?.slice(0, 10),
              providerPayload: result.payload,
            }
          : {}),
      },
    });
  }

  /**
   * Kết thúc một yêu cầu hoàn PENDING rồi cập nhật payment. Trả `false` nếu yêu cầu đã
   * được kết luận trước đó (hai lần gửi lại chạy song song): khi đó không đổi gì.
   */
  private async concludeRefund(
    ref: { id: string; orderId: string },
    refundId: string,
    conclusion: RefundConclusion,
  ): Promise<boolean> {
    const outcome = await this.withLockedPayment(ref, async (tx, payment) => {
      const updated = await tx.refund.updateMany({
        where: {
          id: refundId,
          paymentId: payment.id,
          status: RefundStatus.PENDING,
        },
        data: {
          status: conclusion.succeeded
            ? RefundStatus.SUCCEEDED
            : RefundStatus.FAILED,
          completedAt: new Date(),
          message: conclusion.message
            ? truncate(conclusion.message, MESSAGE_MAX_LENGTH)
            : null,
          ...(conclusion.note ? { note: conclusion.note } : {}),
          ...(conclusion.providerTxnId !== undefined
            ? { providerTxnId: conclusion.providerTxnId }
            : {}),
          ...(conclusion.responseCode !== undefined
            ? { responseCode: conclusion.responseCode.slice(0, 10) }
            : {}),
          ...(conclusion.payload
            ? { providerPayload: conclusion.payload }
            : {}),
        },
      });
      if (updated.count === 0) {
        return { concluded: false as const, event: null };
      }
      if (!conclusion.succeeded) {
        return { concluded: true as const, event: null };
      }

      await this.closePaymentIfFullyRefunded(tx, payment.id);
      const refund = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
        select: { amount: true },
      });
      return {
        concluded: true as const,
        event: toRefundedEvent(payment, refund.amount, true),
      };
    });

    if (outcome.event) {
      this.events.emit(DomainEvent.PAYMENT_REFUNDED, outcome.event);
    }
    return outcome.concluded;
  }

  /**
   * Hoàn đủ thì payment chuyển REFUNDED. Trong lúc chờ VNPay có thể đã hủy thêm kiện
   * khác: khi đó còn phần phải hoàn nên payment ở lại REFUND_PENDING.
   */
  private async closePaymentIfFullyRefunded(
    tx: Prisma.TransactionClient,
    paymentId: string,
  ): Promise<void> {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: REFUND_CONTEXT_SELECT,
    });
    if (summarizeRefund(payment).outstandingAmount > 0) {
      return;
    }
    await tx.payment.updateMany({
      where: { id: payment.id, status: PaymentStatus.REFUND_PENDING },
      data: { status: PaymentStatus.REFUNDED },
    });
  }

  private async findRefundPending(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: { id: true, orderId: true, method: true, status: true },
    });
    if (!payment) {
      throw paymentNotFound();
    }
    assertRefundPending(payment.status);
    return payment;
  }

  /**
   * Khóa đơn hàng rồi đọc lại payment, cùng khóa với thao tác hủy kiện và IPN nên số tiền
   * cần hoàn không đổi giữa lúc tính và lúc ghi.
   */
  private withLockedPayment<T>(
    ref: { id: string; orderId: string },
    run: (tx: Prisma.TransactionClient, payment: RefundContext) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${ref.orderId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: ref.id },
        select: REFUND_CONTEXT_SELECT,
      });
      if (!payment) {
        throw paymentNotFound();
      }
      return run(tx, payment);
    });
  }
}

function assertNoPendingRefund(payment: RefundContext): void {
  if (payment.refunds.some((r) => r.status === RefundStatus.PENDING)) {
    throw refundInProgress(
      'Đang có yêu cầu hoàn qua VNPay chưa rõ kết quả. Hãy tra cứu trên cổng VNPay rồi xác nhận kết quả của yêu cầu đó trước, để không hoàn hai lần.',
    );
  }
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function toRefundedEvent(
  payment: RefundContext,
  amount: number,
  viaVnpay: boolean,
): PaymentRefundedEvent {
  return {
    paymentId: payment.id,
    orderId: payment.orderId,
    orderCode: payment.order.code,
    customerId: payment.order.customerId,
    amount,
    viaVnpay,
  };
}

function assertRefundPending(status: PaymentStatus): void {
  if (status !== PaymentStatus.REFUND_PENDING) {
    throw new AppException(
      ErrorCode.INVALID_STATUS_TRANSITION,
      `Chỉ hoàn tiền cho giao dịch ở trạng thái REFUND_PENDING (hiện tại: ${status})`,
      HttpStatus.CONFLICT,
    );
  }
}

function paymentNotFound(): AppException {
  return new AppException(
    ErrorCode.PAYMENT_NOT_FOUND,
    'Không tìm thấy giao dịch thanh toán',
    HttpStatus.NOT_FOUND,
  );
}

function nothingToRefund(): AppException {
  return new AppException(
    ErrorCode.INVALID_STATUS_TRANSITION,
    'Giao dịch này không còn khoản nào cần hoàn',
    HttpStatus.CONFLICT,
  );
}

function refundInProgress(message: string): AppException {
  return new AppException(
    ErrorCode.REFUND_IN_PROGRESS,
    message,
    HttpStatus.CONFLICT,
  );
}
