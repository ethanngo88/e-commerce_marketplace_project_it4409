import { formatVnd } from "@/lib/format";
import type { VoucherDiscountType, VoucherTerms } from "@/types/voucher";

/** Khớp quy tắc mã của backend: 4–20 ký tự A–Z hoặc 0–9. */
export const VOUCHER_CODE_PATTERN = /^[A-Z0-9]{4,20}$/;

export function normalizeVoucherCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export const DISCOUNT_TYPE_LABEL: Record<VoucherDiscountType, string> = {
  FIXED_AMOUNT: "Giảm số tiền",
  PERCENTAGE: "Giảm theo %",
  FREE_SHIPPING: "Miễn phí vận chuyển",
};

/** Ví dụ: "Giảm 10% tối đa 50.000₫", "Giảm 20.000₫", "Miễn phí vận chuyển tối đa 30.000₫". */
export function describeDiscount(terms: VoucherTerms): string {
  const cap = terms.maxDiscount ? ` tối đa ${formatVnd(terms.maxDiscount)}` : "";
  switch (terms.discountType) {
    case "FIXED_AMOUNT":
      return `Giảm ${formatVnd(terms.discountValue)}`;
    case "PERCENTAGE":
      return `Giảm ${terms.discountValue}%${cap}`;
    case "FREE_SHIPPING":
      return terms.maxDiscount
        ? `Miễn phí vận chuyển${cap}`
        : "Miễn phí vận chuyển";
  }
}

export function describeMinOrder(terms: VoucherTerms): string {
  return terms.minOrderValue > 0
    ? `Đơn từ ${formatVnd(terms.minOrderValue)}`
    : "Mọi đơn hàng";
}
