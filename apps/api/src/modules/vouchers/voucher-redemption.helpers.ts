import {
  OrderStatus,
  Prisma,
  SellerOrderStatus,
  VoucherScope,
} from '../../generated/prisma/client';

/**
 * Trả lại lượt dùng voucher khi đơn bị hủy. Gọi trong transaction hủy đơn, sau khi đã
 * cập nhật trạng thái, và khi đang giữ khóa dòng của đơn (`SELECT ... FOR UPDATE`):
 *
 * - Voucher của shop được trả khi phần đơn của shop đó bị hủy.
 * - Voucher của sàn chỉ được trả khi cả đơn bị hủy; hủy một phần đơn thì khách vẫn được
 *   giảm trên các phần còn lại.
 *
 * Hàm dựa trên trạng thái trong database nên gọi lại nhiều lần cũng không trả lượt hai lần.
 * Trả về số lượt đã trả lại.
 */
export async function releaseVoucherRedemptions(
  tx: Prisma.TransactionClient,
  orderId: string,
  now = new Date(),
): Promise<number> {
  const redemptions = await tx.voucherRedemption.findMany({
    where: {
      orderId,
      releasedAt: null,
      OR: [
        {
          scope: VoucherScope.SHOP,
          sellerOrder: { status: SellerOrderStatus.CANCELLED },
        },
        {
          scope: VoucherScope.PLATFORM,
          order: { status: OrderStatus.CANCELLED },
        },
      ],
    },
    // Cập nhật voucher theo thứ tự id, cùng thứ tự với lúc giữ lượt khi đặt hàng.
    orderBy: { voucherId: 'asc' },
    select: { id: true, voucherId: true },
  });

  let released = 0;
  for (const redemption of redemptions) {
    const marked = await tx.voucherRedemption.updateMany({
      where: { id: redemption.id, releasedAt: null },
      data: { releasedAt: now },
    });
    if (marked.count !== 1) {
      continue;
    }
    await tx.$executeRaw`
      UPDATE vouchers
      SET used_count = GREATEST(used_count - 1, 0), updated_at = ${now}
      WHERE id = ${redemption.voucherId}::uuid`;
    released += 1;
  }
  return released;
}
