import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { findPaymentToRefund } from '../payments/refund.helpers';

/**
 * Khóa dòng đơn hàng cho tới hết transaction. Mọi thao tác đổi trạng thái kiện hàng,
 * thanh toán hay tồn kho của cùng một đơn (khách, seller, admin) phải khóa trước khi
 * đọc trạng thái, để hai thao tác đồng thời không cùng đọc một trạng thái cũ.
 */
export async function lockOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
}

/**
 * COD: payment chuyển PAID khi mọi kiện hàng chưa bị hủy đã giao (DELIVERED) hoặc đã
 * hoàn tất (COMPLETED) (doc 03 mục 6.10). Gọi sau mọi thay đổi trạng thái kiện hàng,
 * kể cả khi hủy kiện cuối cùng còn chưa giao làm cả đơn hoàn tất.
 *
 * `sellerOrderStatuses` là trạng thái của mọi kiện trong đơn SAU thay đổi vừa ghi.
 */
export async function settleCodPaymentIfFulfilled(
  tx: Prisma.TransactionClient,
  order: {
    paymentMethod: PaymentMethod;
    payments: Array<{ id: string; status: PaymentStatus }>;
  },
  sellerOrderStatuses: SellerOrderStatus[],
  now: Date,
): Promise<void> {
  if (order.paymentMethod !== PaymentMethod.COD) {
    return;
  }

  const active = sellerOrderStatuses.filter(
    (status) => status !== SellerOrderStatus.CANCELLED,
  );
  const fulfilled =
    active.length > 0 &&
    active.every(
      (status) =>
        status === SellerOrderStatus.DELIVERED ||
        status === SellerOrderStatus.COMPLETED,
    );
  if (!fulfilled) {
    return;
  }

  const pending = order.payments.find(
    (payment) => payment.status === PaymentStatus.PENDING,
  );
  if (pending) {
    await tx.payment.updateMany({
      where: { id: pending.id, status: PaymentStatus.PENDING },
      data: { status: PaymentStatus.PAID, paidAt: now },
    });
  }
}

/**
 * Cả đơn hoặc một phần đơn vừa bị hủy. Đã nhận tiền thì payment chờ hoàn; chưa nhận tiền
 * và không còn kiện nào thì payment đang chờ bị đóng.
 *
 * @returns `true` nếu vừa phát sinh khoản cần hoàn, để báo cho Admin.
 */
export async function closePaymentsAfterCancel(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    payments: Array<{ id: string; status: PaymentStatus; paidAt: Date | null }>;
  },
  orderStatus: OrderStatus,
): Promise<boolean> {
  const paid = findPaymentToRefund(order.payments);
  if (paid) {
    const { count } = await tx.payment.updateMany({
      where: { id: paid.id, status: paid.status },
      data: { status: PaymentStatus.REFUND_PENDING },
    });
    return count > 0;
  }
  if (orderStatus === OrderStatus.CANCELLED) {
    await tx.payment.updateMany({
      where: { orderId: order.id, status: PaymentStatus.PENDING },
      data: { status: PaymentStatus.CANCELLED },
    });
  }
  return false;
}

/** Cộng số lượng đã bán của sản phẩm khi kiện hàng hoàn tất. */
export async function increaseSoldCounts(
  tx: Prisma.TransactionClient,
  items: Array<{ productId: string; quantity: number }>,
): Promise<void> {
  const quantityByProduct = new Map<string, number>();
  for (const { productId, quantity } of items) {
    quantityByProduct.set(
      productId,
      (quantityByProduct.get(productId) ?? 0) + quantity,
    );
  }
  for (const [id, quantity] of quantityByProduct) {
    await tx.product.update({
      where: { id },
      data: { soldCount: { increment: quantity } },
    });
  }
}

/** Trạng thái của cả đơn suy ra từ trạng thái các kiện hàng (doc 04 mục 5.2). */
export function computeOrderStatus(
  current: OrderStatus,
  sellerOrderStatuses: SellerOrderStatus[],
): OrderStatus {
  const active = sellerOrderStatuses.filter(
    (status) => status !== SellerOrderStatus.CANCELLED,
  );
  if (sellerOrderStatuses.length > 0 && active.length === 0) {
    return OrderStatus.CANCELLED;
  }
  const completed =
    active.length > 0 &&
    active.every((status) => status === SellerOrderStatus.COMPLETED);
  return completed ? OrderStatus.COMPLETED : current;
}
