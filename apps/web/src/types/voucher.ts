/**
 * Kiểu dữ liệu mã giảm giá, khớp DTO của backend (`apps/api/src/modules/vouchers/dto`).
 */

export type VoucherScope = "PLATFORM" | "SHOP";
export type VoucherDiscountType = "FIXED_AMOUNT" | "PERCENTAGE" | "FREE_SHIPPING";
export type VoucherState = "UPCOMING" | "ONGOING" | "USED_UP" | "EXPIRED" | "DISABLED";

/** Điều khoản giảm giá: đủ để mô tả mã cho người dùng. */
export interface VoucherTerms {
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscount: number | null;
  minOrderValue: number;
}

/** Mã trong trang quản lý của Admin (mã của sàn) hoặc Seller (mã của shop). */
export interface Voucher extends VoucherTerms {
  id: string;
  code: string;
  scope: VoucherScope;
  store: { id: string; name: string; slug: string } | null;
  name: string;
  usageLimit: number | null;
  perUserLimit: number;
  usedCount: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  state: VoucherState;
  createdAt: string;
  updatedAt: string;
}

/** Mã khách còn dùng được lúc này (`GET /vouchers/available`). */
export interface AvailableVoucher extends VoucherTerms {
  id: string;
  code: string;
  name: string;
  scope: VoucherScope;
  storeId: string | null;
  endsAt: string;
  remainingUses: number | null;
}

/** Mã đã áp vào đơn. */
export interface AppliedVoucher {
  code: string;
  name: string;
  scope: VoucherScope;
  discountType: VoucherDiscountType;
  amount: number;
}

export interface OrderVoucher extends AppliedVoucher {
  sellerOrderId: string | null;
  /** Đơn hoặc phần đơn đã hủy và lượt dùng đã được trả lại. */
  released: boolean;
}
