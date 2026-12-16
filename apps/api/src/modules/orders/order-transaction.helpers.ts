import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SellerOrderStatus,
} from '../../generated/prisma/client';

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
