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
import { DomainEvent } from '../../common/events/domain-events';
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
import { VnpayProvider } from './vnpay.provider';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPIRATION_INTERVAL_MS = 60_000;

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
      const sanitizedPayload = query as Prisma.InputJsonValue;

      const txOutcome = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${paymentRef.orderId}::uuid FOR UPDATE`;

        const payment = await tx.payment.findUnique({
          where: { id: paymentRef.id },
          select: {
            id: true,
            orderId: true,
            amount: true,
            status: true,
            order: {
              select: {
                code: true,
                customerId: true,
              },
            },
          },
        });

        if (!payment) {
          return { rsp: { RspCode: '01', Message: 'Order not found' } };
        }

        if (verified.amount !== payment.amount * 100) {
          return { rsp: { RspCode: '04', Message: 'Invalid amount' } };
        }

        if (payment.status !== PaymentStatus.PENDING) {
          return { rsp: { RspCode: '02', Message: 'Order already confirmed' } };
        }

        if (isSuccess) {
          const txnNo =
            verified.transactionNo && verified.transactionNo !== '0'
              ? verified.transactionNo
              : null;
          const paidAt = new Date();

          const result = await tx.payment.updateMany({
            where: { id: payment.id, status: PaymentStatus.PENDING },
            data: {
              status: PaymentStatus.PAID,
              providerTxnId: txnNo,
              providerPayload: sanitizedPayload,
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
            providerPayload: sanitizedPayload,
          },
        });

        if (failedResult.count === 0) {
          return { rsp: { RspCode: '02', Message: 'Order already confirmed' } };
        }

        return {
          rsp: { RspCode: '00', Message: 'Confirm Success' },
          eventName: DomainEvent.PAYMENT_FAILED,
          eventPayload: {
            paymentId: payment.id,
            orderId: payment.orderId,
            orderCode: payment.order.code,
            customerId: payment.order.customerId,
            reason: verified.responseCode
              ? `Mã lỗi VNPay ${verified.responseCode}`
              : null,
          },
        };
      });

      if (txOutcome.eventName && txOutcome.eventPayload) {
        await this.events.emitAsync(
          txOutcome.eventName,
          txOutcome.eventPayload,
        );
      }

      return txOutcome.rsp;
    } catch (error) {
      this.logger.error(
        `VNPay IPN processing failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { RspCode: '99', Message: 'Unknown error' };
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

    return {
      orderId: payment.orderId,
      orderCode: payment.order.code,
      success,
    };
  }

  /**
   * Đánh dấu hết hạn các đơn VNPay quá hạn thanh toán và phát sự kiện hủy đơn/hoàn kho.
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

          if (
            updatedPending.count === 0 &&
            latestPayment.status !== PaymentStatus.FAILED
          ) {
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
          await this.events.emitAsync(
            DomainEvent.PAYMENT_EXPIRED,
            expiredOrder,
          );
        }
      } finally {
        this.inFlightExpirations.delete(candidate.id);
      }
    }

    return expiredCount;
  }
}
