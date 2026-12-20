import { HttpStatus } from '@nestjs/common';
import * as crypto from 'crypto';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { vnDay } from '../../common/utils/vn-day';
import {
  Prisma,
  ProductStatus,
  SellerStatus,
} from '../../generated/prisma/client';
import { AppliedVoucherDto } from '../vouchers/dto/voucher.dto';
import { AppliedVoucher, PricingResult } from '../vouchers/voucher-pricing';
import {
  OrderPreviewDto,
  OrderPreviewGroupDto,
  OrderPreviewItemDto,
} from './dto/order.dto';

const ORDER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const CHECKOUT_CART_ITEM_SELECT = {
  id: true,
  quantity: true,
  variant: {
    select: {
      id: true,
      sku: true,
      name: true,
      price: true,
      isActive: true,
      inventory: { select: { quantity: true } },
      product: {
        select: {
          id: true,
          name: true,
          status: true,
          deletedAt: true,
          images: {
            orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
            take: 1,
            select: { url: true },
          },
          store: {
            select: {
              id: true,
              name: true,
              slug: true,
              seller: { select: { userId: true, status: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartItemSelect;

type CheckoutCartItemRecord = Prisma.CartItemGetPayload<{
  select: typeof CHECKOUT_CART_ITEM_SELECT;
}>;

export function validateCartItemsForOrder(
  userId: string,
  requestedIds: string[],
  cartItems: CheckoutCartItemRecord[],
): void {
  if (cartItems.length === 0 || cartItems.length !== requestedIds.length) {
    throw new AppException(
      ErrorCode.CART_EMPTY,
      'Giỏ hàng trống hoặc có sản phẩm không còn trong giỏ',
      HttpStatus.BAD_REQUEST,
    );
  }

  for (const item of cartItems) {
    const { variant } = item;
    const { product } = variant;
    const { store } = product;

    if (store.seller.userId === userId) {
      throw new AppException(
        ErrorCode.CANNOT_BUY_OWN_PRODUCT,
        'Không thể đặt mua sản phẩm của chính cửa hàng bạn',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (
      product.status !== ProductStatus.ACTIVE ||
      product.deletedAt !== null ||
      !variant.isActive ||
      store.seller.status !== SellerStatus.APPROVED
    ) {
      throw new AppException(
        ErrorCode.ITEMS_NOT_AVAILABLE,
        'Một số sản phẩm trong đơn hàng hiện không còn khả dụng',
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}

/** Một phần đơn trước khi áp voucher. */
export type StoreGroup = Pick<
  OrderPreviewGroupDto,
  'store' | 'items' | 'subtotal' | 'shippingFee' | 'total'
>;

export function groupCartItemsByStore(
  cartItems: CheckoutCartItemRecord[],
  shippingFeePerStore: number,
): {
  groups: StoreGroup[];
  sellerUserByStoreId: Map<string, string>;
  subtotal: number;
  shippingFee: number;
  total: number;
} {
  const storeMap = new Map<
    string,
    {
      store: { id: string; name: string; slug: string };
      items: OrderPreviewItemDto[];
      subtotal: number;
    }
  >();
  const sellerUserByStoreId = new Map<string, string>();

  for (const item of cartItems) {
    const { variant } = item;
    const { product } = variant;
    const { store } = product;

    sellerUserByStoreId.set(store.id, store.seller.userId);
    const unitPrice = variant.price;
    const lineTotal = unitPrice * item.quantity;

    const previewItem: OrderPreviewItemDto = {
      cartItemId: item.id,
      variantId: variant.id,
      productId: product.id,
      productName: product.name,
      variantName: variant.name,
      sku: variant.sku,
      imageUrl: product.images[0]?.url ?? null,
      unitPrice,
      quantity: item.quantity,
      lineTotal,
    };

    const existing = storeMap.get(store.id);
    if (existing) {
      existing.items.push(previewItem);
      existing.subtotal += lineTotal;
    } else {
      storeMap.set(store.id, {
        store: { id: store.id, name: store.name, slug: store.slug },
        items: [previewItem],
        subtotal: lineTotal,
      });
    }
  }

  const sortedStoreIds = [...storeMap.keys()].sort();
  const groups: StoreGroup[] = [];
  let subtotal = 0;
  let shippingFee = 0;

  for (const storeId of sortedStoreIds) {
    const entry = storeMap.get(storeId)!;
    const groupTotal = entry.subtotal + shippingFeePerStore;
    groups.push({
      store: entry.store,
      items: entry.items,
      subtotal: entry.subtotal,
      shippingFee: shippingFeePerStore,
      total: groupTotal,
    });
    subtotal += entry.subtotal;
    shippingFee += shippingFeePerStore;
  }

  return {
    groups,
    sellerUserByStoreId,
    subtotal,
    shippingFee,
    total: subtotal + shippingFee,
  };
}

export function toPricingInput(groups: StoreGroup[]) {
  return groups.map((g) => ({
    storeId: g.store.id,
    subtotal: g.subtotal,
    shippingFee: g.shippingFee,
  }));
}

function toAppliedVoucherDto(
  applied: AppliedVoucher | undefined,
): AppliedVoucherDto | null {
  if (!applied) {
    return null;
  }
  return {
    code: applied.voucher.code,
    name: applied.voucher.name,
    scope: applied.voucher.scope,
    discountType: applied.voucher.discountType,
    amount: applied.amount,
  };
}

export function toOrderPreviewDto(
  groups: StoreGroup[],
  pricing: PricingResult,
): OrderPreviewDto {
  const shopApplied = new Map(
    pricing.applied
      .filter((a) => a.storeId !== null)
      .map((a) => [a.storeId!, a]),
  );
  return {
    groups: groups.map((group, idx) => ({
      store: group.store,
      items: group.items,
      subtotal: group.subtotal,
      shippingFee: group.shippingFee,
      shopDiscount: pricing.groups[idx].shopDiscount,
      platformDiscount: pricing.groups[idx].platformDiscount,
      total: pricing.groups[idx].total,
      shopVoucher: toAppliedVoucherDto(shopApplied.get(group.store.id)),
    })),
    subtotal: pricing.subtotal,
    shippingFee: pricing.shippingFee,
    shopDiscount: pricing.shopDiscount,
    platformDiscount: pricing.platformDiscount,
    total: pricing.total,
    platformVoucher: toAppliedVoucherDto(
      pricing.applied.find((a) => a.storeId === null),
    ),
  };
}

export function generateOrderCode(): string {
  const ymd = vnDay(new Date()).replaceAll('-', '');
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += ORDER_CODE_ALPHABET[bytes[i] % ORDER_CODE_ALPHABET.length];
  }
  return `ORD-${ymd}-${suffix}`;
}
