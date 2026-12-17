import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  VoucherDiscountType,
  VoucherScope,
} from '../../generated/prisma/client';
import {
  allocateProportionally,
  CheckoutVouchers,
  NO_VOUCHERS,
  priceOrder,
  PricingGroupInput,
  VoucherTerms,
} from './voucher-pricing';

const SHIP = 30_000;

const group = (storeId: string, subtotal: number): PricingGroupInput => ({
  storeId,
  subtotal,
  shippingFee: SHIP,
});

const voucher = (overrides: Partial<VoucherTerms>): VoucherTerms => ({
  id: `v-${overrides.code ?? 'X'}`,
  code: 'GIAM',
  name: 'Mã thử',
  scope: VoucherScope.PLATFORM,
  storeId: null,
  discountType: VoucherDiscountType.FIXED_AMOUNT,
  discountValue: 10_000,
  maxDiscount: null,
  minOrderValue: 0,
  ...overrides,
});

const shopVoucher = (storeId: string, overrides: Partial<VoucherTerms>) =>
  voucher({
    scope: VoucherScope.SHOP,
    storeId,
    code: `SHOP${storeId}`,
    ...overrides,
  });

const withVouchers = (
  platform: VoucherTerms | null,
  shop: VoucherTerms[] = [],
): CheckoutVouchers => ({
  platform,
  shop: new Map(shop.map((v) => [v.storeId!, v])),
});

function expectAppError(fn: () => unknown, code: string): AppException {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(code);
    return error as AppException;
  }
  throw new Error(`Expected ${code}`);
}

describe('priceOrder', () => {
  it('should keep totals unchanged without vouchers', () => {
    const result = priceOrder(
      [group('a', 100_000), group('b', 50_000)],
      NO_VOUCHERS,
    );

    expect(result.total).toBe(150_000 + 2 * SHIP);
    expect(result.shopDiscount).toBe(0);
    expect(result.platformDiscount).toBe(0);
    expect(result.applied).toEqual([]);
    expect(result.groups.map((g) => g.total)).toEqual([130_000, 80_000]);
  });

  describe('shop vouchers', () => {
    it('should subtract a fixed amount from the shop items only', () => {
      const v = shopVoucher('a', { discountValue: 20_000 });
      const result = priceOrder(
        [group('a', 100_000), group('b', 50_000)],
        withVouchers(null, [v]),
      );

      expect(result.groups[0]).toMatchObject({
        shopDiscount: 20_000,
        total: 110_000,
      });
      expect(result.groups[1]).toMatchObject({
        shopDiscount: 0,
        total: 80_000,
      });
      expect(result.shopDiscount).toBe(20_000);
      expect(result.total).toBe(190_000);
      expect(result.applied).toEqual([
        { voucher: v, amount: 20_000, storeId: 'a' },
      ]);
    });

    it('should cap a fixed amount at the shop subtotal', () => {
      const result = priceOrder(
        [group('a', 15_000)],
        withVouchers(null, [shopVoucher('a', { discountValue: 50_000 })]),
      );

      expect(result.groups[0]).toMatchObject({
        shopDiscount: 15_000,
        total: SHIP,
      });
    });

    it('should round percentages down and respect maxDiscount', () => {
      const uncapped = priceOrder(
        [group('a', 99_999)],
        withVouchers(null, [
          shopVoucher('a', {
            discountType: VoucherDiscountType.PERCENTAGE,
            discountValue: 10,
          }),
        ]),
      );
      expect(uncapped.groups[0].shopDiscount).toBe(9_999);

      const capped = priceOrder(
        [group('a', 1_000_000)],
        withVouchers(null, [
          shopVoucher('a', {
            discountType: VoucherDiscountType.PERCENTAGE,
            discountValue: 20,
            maxDiscount: 50_000,
          }),
        ]),
      );
      expect(capped.groups[0].shopDiscount).toBe(50_000);
    });

    it('should apply free shipping to the shop shipping fee up to maxDiscount', () => {
      const full = priceOrder(
        [group('a', 100_000)],
        withVouchers(null, [
          shopVoucher('a', {
            discountType: VoucherDiscountType.FREE_SHIPPING,
            discountValue: 0,
          }),
        ]),
      );
      expect(full.groups[0]).toMatchObject({
        shopDiscount: SHIP,
        total: 100_000,
      });

      const partial = priceOrder(
        [group('a', 100_000)],
        withVouchers(null, [
          shopVoucher('a', {
            discountType: VoucherDiscountType.FREE_SHIPPING,
            discountValue: 0,
            maxDiscount: 15_000,
          }),
        ]),
      );
      expect(partial.groups[0]).toMatchObject({
        shopDiscount: 15_000,
        total: 115_000,
      });
    });

    it('should check the minimum against the shop subtotal before discounts', () => {
      const v = shopVoucher('a', { minOrderValue: 200_000 });
      const error = expectAppError(
        () =>
          priceOrder(
            [group('a', 150_000), group('b', 100_000)],
            withVouchers(null, [v]),
          ),
        ErrorCode.VOUCHER_MIN_ORDER_NOT_MET,
      );
      expect(error.details).toEqual({
        code: v.code,
        minOrderValue: 200_000,
        subtotal: 150_000,
      });
      expect(error.message).toContain('200.000đ');
    });

    it('should reject a shop voucher whose store is not in the order', () => {
      expectAppError(
        () =>
          priceOrder(
            [group('a', 100_000)],
            withVouchers(null, [shopVoucher('z', {})]),
          ),
        ErrorCode.VOUCHER_NOT_APPLICABLE,
      );
    });
  });

  describe('platform vouchers', () => {
    it('should split a fixed discount across shops by their remaining item value', () => {
      const result = priceOrder(
        [group('a', 300_000), group('b', 100_000)],
        withVouchers(voucher({ discountValue: 40_000 })),
      );

      expect(result.groups.map((g) => g.platformDiscount)).toEqual([
        30_000, 10_000,
      ]);
      expect(result.platformDiscount).toBe(40_000);
      expect(result.total).toBe(400_000 + 2 * SHIP - 40_000);
    });

    it('should apply after shop vouchers and use what is left of each shop', () => {
      const result = priceOrder(
        [group('a', 200_000), group('b', 100_000)],
        withVouchers(
          voucher({
            discountType: VoucherDiscountType.PERCENTAGE,
            discountValue: 10,
          }),
          [shopVoucher('a', { discountValue: 100_000 })],
        ),
      );

      // Còn lại: a = 100.000, b = 100.000 → mã sàn 10% = 20.000, chia đều.
      expect(result.groups.map((g) => g.shopDiscount)).toEqual([100_000, 0]);
      expect(result.groups.map((g) => g.platformDiscount)).toEqual([
        10_000, 10_000,
      ]);
      expect(result.total).toBe(300_000 + 2 * SHIP - 120_000);
      expect(result.applied.map((a) => a.storeId)).toEqual(['a', null]);
    });

    it('should check the platform minimum against the order subtotal before discounts', () => {
      const result = priceOrder(
        [group('a', 120_000), group('b', 90_000)],
        withVouchers(voucher({ minOrderValue: 200_000 }), [
          shopVoucher('a', { discountValue: 100_000 }),
        ]),
      );
      expect(result.platformDiscount).toBe(10_000);

      expectAppError(
        () =>
          priceOrder(
            [group('a', 199_999)],
            withVouchers(voucher({ minOrderValue: 200_000 })),
          ),
        ErrorCode.VOUCHER_MIN_ORDER_NOT_MET,
      );
    });

    it('should cap free shipping across shops and split it by shipping fee', () => {
      const result = priceOrder(
        [group('a', 100_000), group('b', 100_000), group('c', 100_000)],
        withVouchers(
          voucher({
            discountType: VoucherDiscountType.FREE_SHIPPING,
            discountValue: 0,
            maxDiscount: 50_000,
          }),
        ),
      );

      expect(result.platformDiscount).toBe(50_000);
      expect(result.groups.map((g) => g.platformDiscount)).toEqual([
        16_667, 16_667, 16_666,
      ]);
    });

    it('should only discount shipping that a shop voucher has not already covered', () => {
      const result = priceOrder(
        [group('a', 100_000), group('b', 100_000)],
        withVouchers(
          voucher({
            discountType: VoucherDiscountType.FREE_SHIPPING,
            discountValue: 0,
          }),
          [
            shopVoucher('a', {
              discountType: VoucherDiscountType.FREE_SHIPPING,
              discountValue: 0,
            }),
          ],
        ),
      );

      expect(
        result.groups.map((g) => [g.shopDiscount, g.platformDiscount]),
      ).toEqual([
        [SHIP, 0],
        [0, SHIP],
      ]);
      expect(result.total).toBe(200_000);
    });

    it('should reject a voucher that cannot discount anything', () => {
      expectAppError(
        () =>
          priceOrder(
            [group('a', 100_000)],
            withVouchers(
              voucher({
                discountType: VoucherDiscountType.FREE_SHIPPING,
                discountValue: 0,
              }),
              [
                shopVoucher('a', {
                  discountType: VoucherDiscountType.FREE_SHIPPING,
                  discountValue: 0,
                }),
              ],
            ),
          ),
        ErrorCode.VOUCHER_NOT_APPLICABLE,
      );
    });

    it('should never make a total negative', () => {
      const result = priceOrder(
        [group('a', 10_000), group('b', 20_000)],
        withVouchers(
          voucher({
            discountType: VoucherDiscountType.PERCENTAGE,
            discountValue: 100,
          }),
          [
            shopVoucher('a', {
              discountType: VoucherDiscountType.FREE_SHIPPING,
              discountValue: 0,
            }),
          ],
        ),
      );

      expect(result.groups.map((g) => g.total)).toEqual([0, SHIP]);
      expect(result.groups.every((g) => g.total >= 0)).toBe(true);
    });
  });
});

describe('allocateProportionally', () => {
  it('should split exactly and favour the earlier part on ties', () => {
    expect(allocateProportionally(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocateProportionally(100, [3, 1])).toEqual([75, 25]);
  });

  it('should never give a part more than its weight', () => {
    const weights = [1, 999_999, 7];
    const shares = allocateProportionally(1_000_007, weights);

    expect(shares.reduce((a, b) => a + b, 0)).toBe(1_000_007);
    shares.forEach((share, idx) =>
      expect(share).toBeLessThanOrEqual(weights[idx]),
    );
  });

  it('should stay exact for amounts whose product exceeds 2^53', () => {
    const shares = allocateProportionally(1_999_999_999, [1_999_999_998, 1]);

    expect(shares).toEqual([1_999_999_998, 1]);
  });

  it('should return zeros when there is nothing to split', () => {
    expect(allocateProportionally(0, [5, 5])).toEqual([0, 0]);
    expect(allocateProportionally(10, [0, 0])).toEqual([0, 0]);
  });
});
