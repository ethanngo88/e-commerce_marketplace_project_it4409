import { Injectable } from '@nestjs/common';
import { Paginated } from '../../common/pagination/paginated';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { summarizeRefund } from '../payments/refund.helpers';
import { RefundsService } from '../payments/refunds.service';
import {
  AdminRefundPaymentDto,
  AdminResolveRefundDto,
} from './dto/admin-action.dto';
import { AdminPaymentsQueryDto } from './dto/admin-query.dto';
import { AdminPaymentItemDto } from './dto/admin-response.dto';

/** Các cột của một giao dịch trong trang quản trị, kèm những lần hoàn tiền. */
export const ADMIN_PAYMENT_SELECT = {
  id: true,
  orderId: true,
  method: true,
  amount: true,
  status: true,
  providerTxnId: true,
  expiresAt: true,
  paidAt: true,
  createdAt: true,
  refunds: {
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    select: {
      id: true,
      method: true,
      amount: true,
      status: true,
      providerTxnId: true,
      message: true,
      note: true,
      createdAt: true,
      completedAt: true,
    },
  },
} satisfies Prisma.PaymentSelect;

/** Giao dịch kèm đơn hàng, đủ để tính số tiền cần hoàn. */
const ADMIN_PAYMENT_ITEM_SELECT = {
  ...ADMIN_PAYMENT_SELECT,
  order: {
    select: {
      code: true,
      sellerOrders: { select: { status: true, total: true } },
      payments: { select: { id: true, status: true, paidAt: true } },
    },
  },
} satisfies Prisma.PaymentSelect;

type AdminPaymentRecord = Prisma.PaymentGetPayload<{
  select: typeof ADMIN_PAYMENT_ITEM_SELECT;
}>;

/** Giao dịch thanh toán và hoàn tiền (doc 05 mục 14.4). */
@Injectable()
export class AdminPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundsService,
  ) {}

  async listPayments(
    query: AdminPaymentsQueryDto,
  ): Promise<Paginated<AdminPaymentItemDto>> {
    const { page, limit } = query;
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? { order: { code: { contains: query.q, mode: 'insensitive' } } }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: ADMIN_PAYMENT_ITEM_SELECT,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return Paginated.of(rows.map(toAdminPaymentItem), page, limit, total);
  }

  /** Gửi yêu cầu hoàn tiền sang VNPay; kết quả nằm ở phần tử đầu của `refunds`. */
  async refundPaymentViaVnpay(
    adminId: string,
    paymentId: string,
    dto: AdminRefundPaymentDto,
  ): Promise<AdminPaymentItemDto> {
    await this.refunds.refundViaVnpay(adminId, paymentId, dto.note);
    return this.getPaymentItem(paymentId);
  }

  async refundPayment(
    adminId: string,
    paymentId: string,
    dto: AdminRefundPaymentDto,
  ): Promise<AdminPaymentItemDto> {
    await this.refunds.confirmManualRefund(adminId, paymentId, dto.note);
    return this.getPaymentItem(paymentId);
  }

  async resolveRefund(
    paymentId: string,
    refundId: string,
    dto: AdminResolveRefundDto,
  ): Promise<AdminPaymentItemDto> {
    await this.refunds.resolvePendingRefund(
      paymentId,
      refundId,
      dto.succeeded,
      dto.note,
    );
    return this.getPaymentItem(paymentId);
  }

  private async getPaymentItem(
    paymentId: string,
  ): Promise<AdminPaymentItemDto> {
    return toAdminPaymentItem(
      await this.prisma.payment.findUniqueOrThrow({
        where: { id: paymentId },
        select: ADMIN_PAYMENT_ITEM_SELECT,
      }),
    );
  }
}

export function toAdminPaymentItem({
  order,
  ...payment
}: AdminPaymentRecord): AdminPaymentItemDto {
  return {
    ...payment,
    orderCode: order.code,
    ...summarizeRefund({ ...payment, order }),
  };
}
