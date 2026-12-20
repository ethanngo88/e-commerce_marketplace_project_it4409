import { Prisma } from '../../generated/prisma/client';
import { summarizeRefund } from '../payments/refund.helpers';
import {
  OrderDetailDto,
  OrderRefundDto,
  SellerOrderDto,
} from './dto/order.dto';

export const ORDER_DETAIL_SELECT = {
  id: true,
  code: true,
  status: true,
  paymentMethod: true,
  shippingName: true,
  shippingPhone: true,
  shippingAddress: true,
  subtotal: true,
  shippingFee: true,
  shopDiscount: true,
  platformDiscount: true,
  total: true,
  note: true,
  createdAt: true,
  voucherRedemptions: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: {
      code: true,
      name: true,
      scope: true,
      discountType: true,
      amount: true,
      sellerOrderId: true,
      releasedAt: true,
    },
  },
  payments: {
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    select: {
      id: true,
      method: true,
      status: true,
      amount: true,
      expiresAt: true,
      paidAt: true,
      refunds: { select: { amount: true, status: true } },
    },
  },
  sellerOrders: {
    orderBy: [{ code: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      code: true,
      status: true,
      subtotal: true,
      shippingFee: true,
      shopDiscount: true,
      platformDiscount: true,
      total: true,
      cancelReason: true,
      confirmedAt: true,
      shippedAt: true,
      deliveredAt: true,
      completedAt: true,
      cancelledAt: true,
      store: { select: { id: true, name: true, slug: true } },
      items: {
        orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
        select: {
          id: true,
          productId: true,
          variantId: true,
          productName: true,
          variantName: true,
          sku: true,
          imageUrl: true,
          unitPrice: true,
          quantity: true,
          lineTotal: true,
          review: { select: { id: true } },
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;

type OrderDetailRecord = Prisma.OrderGetPayload<{
  select: typeof ORDER_DETAIL_SELECT;
}>;

export const SELLER_ORDER_SELECT = {
  id: true,
  code: true,
  status: true,
  subtotal: true,
  shippingFee: true,
  shopDiscount: true,
  platformDiscount: true,
  total: true,
  // Chỉ mã của shop gắn với phần đơn; mã của sàn gắn với cả đơn.
  voucherRedemptions: { take: 1, select: { code: true } },
  cancelReason: true,
  confirmedAt: true,
  shippedAt: true,
  deliveredAt: true,
  completedAt: true,
  cancelledAt: true,
  createdAt: true,
  order: {
    select: {
      code: true,
      paymentMethod: true,
      shippingName: true,
      shippingPhone: true,
      shippingAddress: true,
      note: true,
    },
  },
  store: { select: { id: true, name: true, slug: true } },
  items: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      productId: true,
      variantId: true,
      productName: true,
      variantName: true,
      sku: true,
      imageUrl: true,
      unitPrice: true,
      quantity: true,
      lineTotal: true,
    },
  },
} satisfies Prisma.SellerOrderSelect;

type SellerOrderRecord = Prisma.SellerOrderGetPayload<{
  select: typeof SELLER_ORDER_SELECT;
}>;

/** Tổng tiền đã hoàn và đang chờ hoàn của đơn, cộng mọi lần thanh toán. */
function toOrderRefundDto(order: OrderDetailRecord): OrderRefundDto | null {
  const refund = { pendingAmount: 0, refundedAmount: 0 };
  for (const payment of order.payments) {
    const summary = summarizeRefund({ ...payment, order });
    refund.pendingAmount += summary.outstandingAmount;
    refund.refundedAmount += summary.refundedAmount;
  }
  return refund.pendingAmount > 0 || refund.refundedAmount > 0 ? refund : null;
}

export function toOrderDetailDto(order: OrderDetailRecord): OrderDetailDto {
  const latestPayment = order.payments[0] ?? null;
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    paymentMethod: order.paymentMethod,
    shipping: {
      name: order.shippingName,
      phone: order.shippingPhone,
      address: order.shippingAddress,
    },
    subtotal: order.subtotal,
    shippingFee: order.shippingFee,
    shopDiscount: order.shopDiscount,
    platformDiscount: order.platformDiscount,
    total: order.total,
    vouchers: order.voucherRedemptions.map((v) => ({
      code: v.code,
      name: v.name,
      scope: v.scope,
      discountType: v.discountType,
      amount: v.amount,
      sellerOrderId: v.sellerOrderId,
      released: v.releasedAt !== null,
    })),
    note: order.note,
    payment: latestPayment
      ? {
          id: latestPayment.id,
          status: latestPayment.status,
          expiresAt: latestPayment.expiresAt,
        }
      : null,
    refund: toOrderRefundDto(order),
    sellerOrders: order.sellerOrders.map((so) => ({
      id: so.id,
      code: so.code,
      status: so.status,
      subtotal: so.subtotal,
      shippingFee: so.shippingFee,
      shopDiscount: so.shopDiscount,
      platformDiscount: so.platformDiscount,
      total: so.total,
      cancelReason: so.cancelReason,
      confirmedAt: so.confirmedAt,
      shippedAt: so.shippedAt,
      deliveredAt: so.deliveredAt,
      completedAt: so.completedAt,
      cancelledAt: so.cancelledAt,
      store: so.store,
      items: so.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        productName: item.productName,
        variantName: item.variantName,
        sku: item.sku,
        imageUrl: item.imageUrl,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        lineTotal: item.lineTotal,
        reviewed: Boolean(item.review),
      })),
    })),
    createdAt: order.createdAt,
  };
}

export function toSellerOrderDto(row: SellerOrderRecord): SellerOrderDto {
  return {
    id: row.id,
    code: row.code,
    orderCode: row.order.code,
    status: row.status,
    paymentMethod: row.order.paymentMethod,
    subtotal: row.subtotal,
    shippingFee: row.shippingFee,
    shopDiscount: row.shopDiscount,
    platformDiscount: row.platformDiscount,
    total: row.total,
    shopVoucherCode: row.voucherRedemptions[0]?.code ?? null,
    shipping: {
      name: row.order.shippingName,
      phone: row.order.shippingPhone,
      address: row.order.shippingAddress,
    },
    note: row.order.note,
    cancelReason: row.cancelReason,
    confirmedAt: row.confirmedAt,
    shippedAt: row.shippedAt,
    deliveredAt: row.deliveredAt,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
    createdAt: row.createdAt,
    store: row.store,
    items: row.items,
  };
}
