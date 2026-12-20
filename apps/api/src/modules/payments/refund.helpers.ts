import {
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  SellerOrderStatus,
} from '../../generated/prisma/client';

/** Payment đã nhận tiền của khách, kể cả khi tiền đang chờ hoàn hoặc đã hoàn. */
const SETTLED_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID,
  PaymentStatus.REFUND_PENDING,
  PaymentStatus.REFUNDED,
]);

interface PaymentOfOrder {
  id: string;
  status: PaymentStatus;
  paidAt: Date | null;
}

export interface RefundablePayment extends PaymentOfOrder {
  method: PaymentMethod;
  amount: number;
  refunds: Array<{ amount: number; status: RefundStatus }>;
  order: {
    sellerOrders: Array<{ status: SellerOrderStatus; total: number }>;
    /** Mọi payment của đơn, gồm cả payment này. */
    payments: PaymentOfOrder[];
  };
}

/**
 * Payment trả tiền cho đơn: payment PAID, hoặc payment nhận tiền sớm nhất. Payment nhận
 * tiền khác của cùng đơn là khoản khách trả trùng (xem PaymentsService.resolveLateIpn).
 */
function findPrimaryPayment<T extends PaymentOfOrder>(
  payments: T[],
): T | undefined {
  const settled = payments.filter((p) => SETTLED_STATUSES.has(p.status));
  return (
    settled.find((p) => p.status === PaymentStatus.PAID) ??
    settled.sort(
      (a, b) =>
        (a.paidAt?.getTime() ?? Infinity) - (b.paidAt?.getTime() ?? Infinity) ||
        a.id.localeCompare(b.id),
    )[0]
  );
}

/**
 * Payment phải chuyển sang REFUND_PENDING khi vừa hủy một phần đơn. Gồm cả payment
 * REFUNDED: kiện trước đã hoàn xong rồi mới hủy thêm kiện khác thì vẫn phải hoàn tiếp.
 */
export function findPaymentToRefund<T extends PaymentOfOrder>(
  payments: T[],
): T | undefined {
  const primary = findPrimaryPayment(payments);
  return primary && primary.status !== PaymentStatus.REFUND_PENDING
    ? primary
    : undefined;
}

export interface RefundSummary {
  /** Tổng phải trả lại khách, kể cả phần đã hoàn. */
  refundableAmount: number;
  /** Đã hoàn thành công. */
  refundedAmount: number;
  /** Còn phải hoàn. */
  outstandingAmount: number;
}

/**
 * Tiền cần hoàn của một payment.
 *
 * Payment trả tiền cho đơn: hoàn đúng tổng tiền các kiện đã hủy, không hoàn cả `amount`
 * khi các kiện khác vẫn đang giao. Payment khách trả trùng: hoàn toàn bộ.
 *
 * COD: không bao giờ phải hoàn. Khách chỉ trả tiền cho kiện đã giao, mà kiện đã giao thì
 * không hủy được nữa, nên kiện đã hủy là kiện khách chưa trả đồng nào.
 */
export function summarizeRefund(payment: RefundablePayment): RefundSummary {
  const settled = SETTLED_STATUSES.has(payment.status);
  const primary = findPrimaryPayment(payment.order.payments);
  const isDuplicate =
    settled && primary !== undefined && primary.id !== payment.id;

  const cancelledTotal = payment.order.sellerOrders
    .filter((so) => so.status === SellerOrderStatus.CANCELLED)
    .reduce((sum, so) => sum + so.total, 0);
  let refundableAmount = Math.min(cancelledTotal, payment.amount);
  if (payment.method === PaymentMethod.COD) {
    refundableAmount = 0;
  } else if (isDuplicate) {
    refundableAmount = payment.amount;
  }

  const refundedAmount = payment.refunds
    .filter((refund) => refund.status === RefundStatus.SUCCEEDED)
    .reduce((sum, refund) => sum + refund.amount, 0);

  return {
    refundableAmount,
    refundedAmount,
    outstandingAmount: settled
      ? Math.max(0, refundableAmount - refundedAmount)
      : 0,
  };
}
