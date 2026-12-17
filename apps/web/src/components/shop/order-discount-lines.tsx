import { formatVnd } from "@/lib/format";
import type { OrderVoucher } from "@/types/voucher";

export interface OrderDiscountLinesProps {
  vouchers: OrderVoucher[];
  shopDiscount: number;
  platformDiscount: number;
}

/**
 * Các dòng giảm giá của một đơn: mã của shop và mã của sàn, kèm mã đã dùng.
 * Không có giảm giá thì không hiển thị gì.
 */
export function OrderDiscountLines({
  vouchers,
  shopDiscount,
  platformDiscount,
}: OrderDiscountLinesProps) {
  const codesOf = (scope: OrderVoucher["scope"]) =>
    vouchers
      .filter((v) => v.scope === scope)
      .map((v) => (v.released ? `${v.code}, đã trả lượt` : v.code))
      .join("; ");

  return (
    <>
      {shopDiscount > 0 ? (
        <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
          <span>Voucher của shop ({codesOf("SHOP")})</span>
          <span className="shrink-0" data-testid="order-shop-discount">
            −{formatVnd(shopDiscount)}
          </span>
        </div>
      ) : null}
      {platformDiscount > 0 ? (
        <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
          <span>Mã giảm giá của sàn ({codesOf("PLATFORM")})</span>
          <span className="shrink-0" data-testid="order-platform-discount">
            −{formatVnd(platformDiscount)}
          </span>
        </div>
      ) : null}
    </>
  );
}
