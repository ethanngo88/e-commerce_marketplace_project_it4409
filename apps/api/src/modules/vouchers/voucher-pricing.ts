import { HttpStatus } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  VoucherDiscountType,
  VoucherScope,
} from '../../generated/prisma/client';

/** Điều khoản giảm giá của một voucher: đủ để tính tiền, không phụ thuộc database. */
export interface VoucherTerms {
  id: string;
  code: string;
  name: string;
  scope: VoucherScope;
  storeId: string | null;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscount: number | null;
  minOrderValue: number;
}

/** Một phần đơn (hàng của một cửa hàng) trước khi giảm giá. */
export interface PricingGroupInput {
  storeId: string;
  subtotal: number;
  shippingFee: number;
}

export interface PricedGroup extends PricingGroupInput {
  shopDiscount: number;
  platformDiscount: number;
  /** Khách trả cho phần đơn = subtotal + shippingFee - shopDiscount - platformDiscount. */
  total: number;
}

export interface AppliedVoucher {
  voucher: VoucherTerms;
  /** Tổng số tiền voucher này giảm trên đơn. */
  amount: number;
  /** Phần đơn được giảm (voucher SHOP); null với voucher của sàn. */
  storeId: string | null;
}

export interface CheckoutVouchers {
  platform: VoucherTerms | null;
  /** Voucher SHOP theo storeId, tối đa một mã cho mỗi cửa hàng. */
  shop: Map<string, VoucherTerms>;
}

export interface PricingResult {
  groups: PricedGroup[];
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  total: number;
  /** Voucher SHOP theo thứ tự phần đơn, rồi tới voucher của sàn. */
  applied: AppliedVoucher[];
}

export const NO_VOUCHERS: CheckoutVouchers = {
  platform: null,
  shop: new Map(),
};

/**
 * Tính tiền giảm cho cả đơn.
 *
 * 1. Voucher của shop trừ trên phần đơn của shop đó: tiền hàng (FIXED_AMOUNT, PERCENTAGE)
 *    hoặc phí vận chuyển (FREE_SHIPPING).
 * 2. Voucher của sàn tính trên phần còn lại sau bước 1 của mọi phần đơn, rồi chia cho các
 *    phần đơn theo tỷ lệ phần còn lại đó. Nhờ vậy mỗi phần đơn biết chính xác số tiền khách
 *    đã trả cho nó, để hoàn tiền đúng khi chỉ một phần đơn bị hủy.
 *
 * Điều kiện "đơn tối thiểu" so với tạm tính trước giảm giá: của phần đơn (SHOP) hoặc của
 * cả đơn (PLATFORM). Mọi số tiền là số nguyên VND; phần trăm làm tròn xuống.
 */
export function priceOrder(
  groups: PricingGroupInput[],
  vouchers: CheckoutVouchers,
): PricingResult {
  const priced: PricedGroup[] = groups.map((g) => ({
    ...g,
    shopDiscount: 0,
    platformDiscount: 0,
    total: g.subtotal + g.shippingFee,
  }));
  const itemsLeft = groups.map((g) => g.subtotal);
  const shippingLeft = groups.map((g) => g.shippingFee);
  const applied: AppliedVoucher[] = [];

  const storeIds = new Set(groups.map((g) => g.storeId));
  for (const [storeId, voucher] of vouchers.shop) {
    if (!storeIds.has(storeId)) {
      throw voucherNotApplicable(
        voucher,
        `Mã ${voucher.code} chỉ áp dụng cho sản phẩm của cửa hàng phát hành mã`,
      );
    }
  }

  groups.forEach((group, idx) => {
    const voucher = vouchers.shop.get(group.storeId);
    if (!voucher) {
      return;
    }
    assertMinOrderValue(voucher, group.subtotal);
    const onShipping =
      voucher.discountType === VoucherDiscountType.FREE_SHIPPING;
    const amount = discountAmount(
      voucher,
      onShipping ? group.shippingFee : group.subtotal,
    );
    if (onShipping) {
      shippingLeft[idx] -= amount;
    } else {
      itemsLeft[idx] -= amount;
    }
    priced[idx].shopDiscount = amount;
    applied.push({ voucher, amount, storeId: group.storeId });
  });

  const platform = vouchers.platform;
  if (platform) {
    assertMinOrderValue(platform, sum(groups.map((g) => g.subtotal)));
    const bases =
      platform.discountType === VoucherDiscountType.FREE_SHIPPING
        ? shippingLeft
        : itemsLeft;
    const amount = discountAmount(platform, sum(bases));
    allocateProportionally(amount, bases).forEach((share, idx) => {
      priced[idx].platformDiscount = share;
    });
    applied.push({ voucher: platform, amount, storeId: null });
  }

  for (const group of priced) {
    group.total =
      group.subtotal +
      group.shippingFee -
      group.shopDiscount -
      group.platformDiscount;
  }

  return {
    groups: priced,
    subtotal: sum(priced.map((g) => g.subtotal)),
    shippingFee: sum(priced.map((g) => g.shippingFee)),
    shopDiscount: sum(priced.map((g) => g.shopDiscount)),
    platformDiscount: sum(priced.map((g) => g.platformDiscount)),
    total: sum(priced.map((g) => g.total)),
    applied,
  };
}

/**
 * Chia `amount` cho các phần theo tỷ lệ `weights` (phương pháp phần dư lớn nhất):
 * tổng các phần đúng bằng `amount` và không phần nào vượt trọng số của nó khi amount ≤ tổng
 * trọng số. Phần dư bằng nhau thì ưu tiên phần đứng trước. Dùng BigInt vì amount × weight có
 * thể vượt 2^53.
 */
export function allocateProportionally(
  amount: number,
  weights: number[],
): number[] {
  const totalWeight = sum(weights);
  if (amount <= 0 || totalWeight <= 0) {
    return weights.map(() => 0);
  }
  const big = BigInt(amount);
  const bigTotal = BigInt(totalWeight);
  const parts = weights.map((weight, idx) => {
    const product = big * BigInt(weight);
    return {
      idx,
      share: Number(product / bigTotal),
      remainder: product % bigTotal,
    };
  });
  let left = amount - sum(parts.map((p) => p.share));
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder
      ? a.idx - b.idx
      : a.remainder > b.remainder
        ? -1
        : 1,
  );
  for (const part of byRemainder) {
    if (left <= 0) {
      break;
    }
    part.share += 1;
    left -= 1;
  }
  return parts.map((p) => p.share);
}

/** Số tiền voucher giảm trên `base` (tiền hàng, hoặc phí ship với FREE_SHIPPING). */
function discountAmount(voucher: VoucherTerms, base: number): number {
  const cap = voucher.maxDiscount ?? Number.POSITIVE_INFINITY;
  let amount: number;
  switch (voucher.discountType) {
    case VoucherDiscountType.FIXED_AMOUNT:
      amount = Math.min(voucher.discountValue, base);
      break;
    case VoucherDiscountType.PERCENTAGE:
      amount = Math.min(
        Math.floor((base * voucher.discountValue) / 100),
        cap,
        base,
      );
      break;
    case VoucherDiscountType.FREE_SHIPPING:
      amount = Math.min(base, cap);
      break;
  }
  if (amount <= 0) {
    throw voucherNotApplicable(
      voucher,
      voucher.discountType === VoucherDiscountType.FREE_SHIPPING
        ? `Mã ${voucher.code} không giảm thêm được vì phí vận chuyển đã được miễn`
        : `Mã ${voucher.code} không giảm thêm được cho đơn hàng này`,
    );
  }
  return amount;
}

function assertMinOrderValue(voucher: VoucherTerms, subtotal: number): void {
  if (subtotal < voucher.minOrderValue) {
    const target =
      voucher.scope === VoucherScope.SHOP ? 'tiền hàng của shop' : 'tiền hàng';
    throw new AppException(
      ErrorCode.VOUCHER_MIN_ORDER_NOT_MET,
      `Mã ${voucher.code} áp dụng khi ${target} từ ${formatVnd(voucher.minOrderValue)} (hiện có ${formatVnd(subtotal)})`,
      HttpStatus.BAD_REQUEST,
      { code: voucher.code, minOrderValue: voucher.minOrderValue, subtotal },
    );
  }
}

export function voucherNotApplicable(
  voucher: Pick<VoucherTerms, 'code'>,
  message: string,
): AppException {
  return new AppException(
    ErrorCode.VOUCHER_NOT_APPLICABLE,
    message,
    HttpStatus.BAD_REQUEST,
    { code: voucher.code },
  );
}

export function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`;
}

function sum(values: number[]): number {
  return values.reduce((acc, value) => acc + value, 0);
}
