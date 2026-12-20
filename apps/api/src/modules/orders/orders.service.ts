import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  DomainEvent,
  OrderCreatedEvent,
  SellerOrderStatusChangedEvent,
} from '../../common/events/domain-events';
import { Paginated } from '../../common/pagination/paginated';
import { statusLabel } from '../../common/utils/status-label';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentsService } from '../payments/payments.service';
import {
  findPaymentToRefund,
  summarizeRefund,
} from '../payments/refund.helpers';
import { VNPAY_MIN_AMOUNT } from '../payments/vnpay.provider';
import { UsersService } from '../users/users.service';
import { AppliedVoucherDto } from '../vouchers/dto/voucher.dto';
import { releaseVoucherRedemptions } from '../vouchers/voucher-redemption.helpers';
import {
  AppliedVoucher,
  CheckoutVouchers,
  formatVnd,
  NO_VOUCHERS,
  priceOrder,
  PricingResult,
} from '../vouchers/voucher-pricing';
import { VouchersService } from '../vouchers/vouchers.service';
import { settleCodPaymentIfFulfilled } from './order-transaction.helpers';
import {
  CancelOrderDto,
  CreateOrderDto,
  CreateOrderResponseDto,
  OrderDetailDto,
  OrderPreviewDto,
  OrderPreviewGroupDto,
  OrderPreviewItemDto,
  OrderRefundDto,
  OrderSummaryDto,
  PreviewOrderDto,
  QueryOrdersDto,
  QuerySellerOrdersDto,
  SellerOrderDto,
  UpdateSellerOrderStatusDto,
} from './dto/order.dto';

export const MAX_ORDER_TOTAL = 2_000_000_000;
const GMT7_OFFSET_MS = 7 * 60 * 60 * 1000;
const ORDER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const CHECKOUT_CART_ITEM_SELECT = {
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

const ORDER_DETAIL_SELECT = {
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

const SELLER_ORDER_SELECT = {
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

@Injectable()
export class OrdersService {
  private readonly shippingFeePerStore: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    private readonly users: UsersService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
    private readonly vouchers: VouchersService,
  ) {
    this.shippingFeePerStore = config.get<number>(
      'SHIPPING_FEE_PER_SELLER_ORDER',
      30000,
    );
  }

  async preview(
    userId: string,
    dto: PreviewOrderDto,
  ): Promise<OrderPreviewDto> {
    const uniqueIds = [...new Set(dto.cartItemIds)];
    const cartItems = await this.prisma.cartItem.findMany({
      where: {
        id: { in: uniqueIds },
        cart: { userId },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: CHECKOUT_CART_ITEM_SELECT,
    });

    validateCartItemsForOrder(userId, uniqueIds, cartItems);

    const stockIssues: Array<{
      variantId: string;
      requested: number;
      available: number;
    }> = [];
    for (const item of cartItems) {
      const available = item.variant.inventory?.quantity ?? 0;
      if (item.quantity > available) {
        stockIssues.push({
          variantId: item.variant.id,
          requested: item.quantity,
          available,
        });
      }
    }
    if (stockIssues.length > 0) {
      throw new AppException(
        ErrorCode.INSUFFICIENT_STOCK,
        'Sản phẩm không đủ số lượng trong kho',
        HttpStatus.CONFLICT,
        stockIssues,
      );
    }

    const { groups } = groupCartItemsByStore(
      cartItems,
      this.shippingFeePerStore,
    );
    const vouchers = await this.resolveVouchers(
      this.prisma,
      userId,
      dto.voucherCodes,
      groups,
    );

    return toOrderPreviewDto(
      groups,
      priceOrder(toPricingInput(groups), vouchers),
    );
  }

  async create(
    userId: string,
    dto: CreateOrderDto,
    clientIp: string,
  ): Promise<CreateOrderResponseDto> {
    const uniqueIds = [...new Set(dto.cartItemIds)];

    const txResult = await this.prisma.$transaction(async (tx) => {
      // Khóa giỏ hàng của user: hai lần bấm đặt hàng (hoặc hai tab) phải chạy lần lượt.
      // Lần sau đọc lại giỏ sau khi lần trước đã xóa item nên nhận CART_EMPTY,
      // thay vì tạo đơn thứ hai và trừ kho hai lần.
      await tx.$queryRaw`SELECT id FROM carts WHERE user_id = ${userId}::uuid FOR UPDATE`;

      const address = await this.users.findAddressForUser(
        userId,
        dto.addressId,
        tx,
      );
      const shippingAddress = [
        address.street,
        address.ward,
        address.district,
        address.province,
      ].join(', ');

      const cartItems = await tx.cartItem.findMany({
        where: {
          id: { in: uniqueIds },
          cart: { userId },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: CHECKOUT_CART_ITEM_SELECT,
      });

      validateCartItemsForOrder(userId, uniqueIds, cartItems);

      const { groups, sellerUserByStoreId, total } = groupCartItemsByStore(
        cartItems,
        this.shippingFeePerStore,
      );

      // Kiểm tra trên tổng trước giảm giá: mọi cột tiền của đơn đều nằm trong kiểu INTEGER.
      if (total >= MAX_ORDER_TOTAL) {
        throw new AppException(
          ErrorCode.ORDER_TOTAL_EXCEEDED,
          'Tổng giá trị đơn hàng phải nhỏ hơn 2 tỷ đồng',
          HttpStatus.BAD_REQUEST,
        );
      }

      const now = new Date();
      const vouchers = await this.resolveVouchers(
        tx,
        userId,
        dto.voucherCodes,
        groups,
        now,
      );
      const pricing = priceOrder(toPricingInput(groups), vouchers);

      if (
        dto.paymentMethod === PaymentMethod.VNPAY &&
        pricing.total < VNPAY_MIN_AMOUNT
      ) {
        throw new AppException(
          ErrorCode.PAYMENT_AMOUNT_TOO_LOW,
          `VNPay chỉ nhận giao dịch từ ${formatVnd(VNPAY_MIN_AMOUNT)}; đơn sau giảm giá còn ${formatVnd(pricing.total)}, vui lòng chọn thanh toán khi nhận hàng`,
          HttpStatus.BAD_REQUEST,
        );
      }

      // Giữ lượt dùng voucher trong cùng transaction: đơn lỗi thì lượt được trả lại ngay.
      if (pricing.applied.length > 0) {
        await this.vouchers.reserve(tx, pricing.applied, now);
      }

      await this.inventory.decreaseMany(
        tx,
        cartItems.map((ci) => ({
          variantId: ci.variant.id,
          quantity: ci.quantity,
        })),
      );

      const orderCode = generateOrderCode();
      const initialOrderStatus =
        dto.paymentMethod === PaymentMethod.COD
          ? OrderStatus.PROCESSING
          : OrderStatus.PENDING_PAYMENT;

      const createdOrder = await tx.order.create({
        data: {
          code: orderCode,
          customerId: userId,
          status: initialOrderStatus,
          paymentMethod: dto.paymentMethod,
          shippingName: address.recipientName,
          shippingPhone: address.phone,
          shippingAddress,
          subtotal: pricing.subtotal,
          shippingFee: pricing.shippingFee,
          shopDiscount: pricing.shopDiscount,
          platformDiscount: pricing.platformDiscount,
          total: pricing.total,
          note: dto.note ?? null,
        },
        select: { id: true, code: true },
      });

      const createdSellerOrders: OrderCreatedEvent['sellerOrders'] = [];
      const sellerOrderIdByStore = new Map<string, string>();

      for (let idx = 0; idx < groups.length; idx++) {
        const group = groups[idx];
        const priced = pricing.groups[idx];
        const sellerOrderCode = `${orderCode}-${idx + 1}`;
        const createdSo = await tx.sellerOrder.create({
          data: {
            code: sellerOrderCode,
            orderId: createdOrder.id,
            storeId: group.store.id,
            status: SellerOrderStatus.PENDING,
            subtotal: priced.subtotal,
            shippingFee: priced.shippingFee,
            shopDiscount: priced.shopDiscount,
            platformDiscount: priced.platformDiscount,
            total: priced.total,
            items: {
              create: group.items.map((item) => ({
                productId: item.productId,
                variantId: item.variantId,
                productName: item.productName,
                variantName: item.variantName,
                sku: item.sku,
                imageUrl: item.imageUrl,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                lineTotal: item.lineTotal,
              })),
            },
          },
          select: { id: true, code: true, storeId: true, total: true },
        });

        createdSellerOrders.push({
          sellerOrderId: createdSo.id,
          code: createdSo.code,
          storeId: createdSo.storeId,
          sellerUserId: sellerUserByStoreId.get(createdSo.storeId)!,
          total: createdSo.total,
        });
        sellerOrderIdByStore.set(createdSo.storeId, createdSo.id);
      }

      if (pricing.applied.length > 0) {
        await tx.voucherRedemption.createMany({
          data: pricing.applied.map((applied) => ({
            voucherId: applied.voucher.id,
            orderId: createdOrder.id,
            sellerOrderId: applied.storeId
              ? sellerOrderIdByStore.get(applied.storeId)!
              : null,
            userId,
            scope: applied.voucher.scope,
            code: applied.voucher.code,
            name: applied.voucher.name,
            discountType: applied.voucher.discountType,
            amount: applied.amount,
          })),
        });
      }

      const { paymentUrl } = await this.payments.createInitialPayment(tx, {
        orderId: createdOrder.id,
        orderCode: createdOrder.code,
        amount: pricing.total,
        method: dto.paymentMethod,
        clientIp,
      });

      const removed = await tx.cartItem.deleteMany({
        where: {
          id: { in: uniqueIds },
          cart: { userId },
        },
      });
      // Lớp bảo vệ thứ hai: item đã bị một request khác lấy mất thì hủy cả transaction
      // (kho vừa trừ được hoàn lại cùng lúc).
      if (removed.count !== uniqueIds.length) {
        throw new AppException(
          ErrorCode.CART_EMPTY,
          'Giỏ hàng trống hoặc có sản phẩm không còn trong giỏ',
          HttpStatus.BAD_REQUEST,
        );
      }

      const fullOrder = await tx.order.findUniqueOrThrow({
        where: { id: createdOrder.id },
        select: ORDER_DETAIL_SELECT,
      });

      return {
        order: toOrderDetailDto(fullOrder),
        paymentUrl,
        eventPayload: {
          orderId: createdOrder.id,
          orderCode: createdOrder.code,
          customerId: userId,
          sellerOrders: createdSellerOrders,
        } satisfies OrderCreatedEvent,
      };
    });

    this.events.emit(DomainEvent.ORDER_CREATED, txResult.eventPayload);

    return {
      order: txResult.order,
      paymentUrl: txResult.paymentUrl,
    };
  }

  async listCustomerOrders(
    userId: string,
    query: QueryOrdersDto,
  ): Promise<Paginated<OrderSummaryDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.OrderWhereInput = {
      customerId: userId,
      ...(query.status ? { status: query.status } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          code: true,
          status: true,
          paymentMethod: true,
          subtotal: true,
          shippingFee: true,
          shopDiscount: true,
          platformDiscount: true,
          total: true,
          createdAt: true,
          _count: { select: { sellerOrders: true } },
          payments: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { status: true, expiresAt: true },
          },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    const items: OrderSummaryDto[] = rows.map((row) => ({
      id: row.id,
      code: row.code,
      status: row.status,
      paymentMethod: row.paymentMethod,
      subtotal: row.subtotal,
      shippingFee: row.shippingFee,
      shopDiscount: row.shopDiscount,
      platformDiscount: row.platformDiscount,
      total: row.total,
      sellerOrderCount: row._count.sellerOrders,
      latestPaymentStatus: row.payments[0]?.status ?? null,
      paymentExpiresAt: row.payments[0]?.expiresAt ?? null,
      createdAt: row.createdAt,
    }));

    return Paginated.of(items, page, limit, total);
  }

  async getCustomerOrder(
    userId: string,
    orderId: string,
  ): Promise<OrderDetailDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId: userId },
      select: ORDER_DETAIL_SELECT,
    });

    if (!order) {
      throw orderNotFound();
    }

    return toOrderDetailDto(order);
  }

  async cancelOrder(
    userId: string,
    orderId: string,
    dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;

      const order = await tx.order.findFirst({
        where: { id: orderId, customerId: userId },
        select: {
          id: true,
          customerId: true,
          status: true,
          payments: { select: { id: true, status: true, paidAt: true } },
          sellerOrders: {
            select: {
              id: true,
              code: true,
              status: true,
              store: { select: { name: true } },
              items: { select: { variantId: true, quantity: true } },
            },
          },
        },
      });

      if (!order) {
        throw orderNotFound();
      }

      const canCancelOrder =
        (order.status === OrderStatus.PENDING_PAYMENT ||
          order.status === OrderStatus.PROCESSING) &&
        order.sellerOrders.length > 0 &&
        order.sellerOrders.every(
          (so) => so.status === SellerOrderStatus.PENDING,
        );

      if (!canCancelOrder) {
        throw invalidTransition(
          'Chỉ có thể hủy toàn bộ đơn hàng khi tất cả kiện hàng còn ở trạng thái PENDING',
        );
      }

      const now = new Date();
      const cancelReason = dto.reason ?? 'Khách hàng hủy đơn hàng';

      const sellerOrderUpdate = await tx.sellerOrder.updateMany({
        where: {
          orderId: order.id,
          status: SellerOrderStatus.PENDING,
        },
        data: {
          status: SellerOrderStatus.CANCELLED,
          cancelReason,
          cancelledAt: now,
        },
      });
      if (sellerOrderUpdate.count !== order.sellerOrders.length) {
        throw invalidTransition(
          'Chỉ có thể hủy toàn bộ đơn hàng khi tất cả kiện hàng còn ở trạng thái PENDING',
        );
      }

      const orderUpdate = await tx.order.updateMany({
        where: {
          id: order.id,
          status: {
            in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PROCESSING],
          },
        },
        data: { status: OrderStatus.CANCELLED },
      });
      if (orderUpdate.count !== 1) {
        throw invalidTransition(
          'Trạng thái đơn hàng đã thay đổi, không thể hủy',
        );
      }

      const itemsToRestore = order.sellerOrders.flatMap((so) => so.items);
      if (itemsToRestore.length > 0) {
        await this.inventory.increaseMany(tx, itemsToRestore);
      }
      await releaseVoucherRedemptions(tx, order.id, now);

      const paidPayment = findPaymentToRefund(order.payments);
      if (paidPayment) {
        await tx.payment.updateMany({
          where: { id: paidPayment.id, status: paidPayment.status },
          data: { status: PaymentStatus.REFUND_PENDING },
        });
      } else {
        await tx.payment.updateMany({
          where: { orderId: order.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.CANCELLED },
        });
      }

      const updated = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: ORDER_DETAIL_SELECT,
      });

      const eventsPayload: SellerOrderStatusChangedEvent[] =
        order.sellerOrders.map((so) => ({
          orderId: order.id,
          sellerOrderId: so.id,
          sellerOrderCode: so.code,
          customerId: order.customerId,
          storeName: so.store.name,
          status: SellerOrderStatus.CANCELLED,
          reason: cancelReason,
        }));

      return { order: toOrderDetailDto(updated), eventsPayload };
    });

    for (const payload of txResult.eventsPayload) {
      this.events.emit(DomainEvent.SELLER_ORDER_STATUS_CHANGED, payload);
    }

    return txResult.order;
  }

  async cancelSellerOrder(
    userId: string,
    orderId: string,
    sellerOrderId: string,
    dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;

      const order = await tx.order.findFirst({
        where: { id: orderId, customerId: userId },
        select: {
          id: true,
          customerId: true,
          status: true,
          paymentMethod: true,
          payments: { select: { id: true, status: true, paidAt: true } },
          sellerOrders: {
            select: {
              id: true,
              code: true,
              status: true,
              store: { select: { name: true } },
              items: { select: { variantId: true, quantity: true } },
            },
          },
        },
      });

      if (!order) {
        throw orderNotFound();
      }

      const target = order.sellerOrders.find((so) => so.id === sellerOrderId);
      if (!target) {
        throw orderNotFound();
      }

      if (
        order.status !== OrderStatus.PROCESSING ||
        target.status !== SellerOrderStatus.PENDING
      ) {
        throw invalidTransition(
          order.status === OrderStatus.PENDING_PAYMENT
            ? 'Đơn hàng chưa thanh toán chỉ hỗ trợ hủy toàn bộ đơn'
            : `Không thể hủy kiện hàng đang ở trạng thái ${statusLabel(target.status)}`,
        );
      }

      const now = new Date();
      const cancelReason = dto.reason ?? 'Khách hàng hủy kiện hàng';

      const sellerOrderUpdate = await tx.sellerOrder.updateMany({
        where: {
          id: target.id,
          status: SellerOrderStatus.PENDING,
          order: { status: OrderStatus.PROCESSING },
        },
        data: {
          status: SellerOrderStatus.CANCELLED,
          cancelReason,
          cancelledAt: now,
        },
      });
      if (sellerOrderUpdate.count !== 1) {
        throw invalidTransition(
          `Không thể hủy kiện hàng đang ở trạng thái ${statusLabel(target.status)}`,
        );
      }

      if (target.items.length > 0) {
        await this.inventory.increaseMany(tx, target.items);
      }

      const statusesAfter = order.sellerOrders.map((so) =>
        so.id === target.id ? SellerOrderStatus.CANCELLED : so.status,
      );
      const nextOrderStatus = computeOrderStatus(order.status, statusesAfter);
      if (nextOrderStatus !== order.status) {
        await tx.order.updateMany({
          where: { id: order.id, status: order.status },
          data: { status: nextOrderStatus },
        });
      }
      await releaseVoucherRedemptions(tx, order.id, now);

      const paidPayment = findPaymentToRefund(order.payments);
      if (paidPayment) {
        await tx.payment.updateMany({
          where: { id: paidPayment.id, status: paidPayment.status },
          data: { status: PaymentStatus.REFUND_PENDING },
        });
      } else if (nextOrderStatus === OrderStatus.CANCELLED) {
        await tx.payment.updateMany({
          where: { orderId: order.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.CANCELLED },
        });
      } else {
        // Hủy kiện cuối cùng chưa giao có thể làm cả đơn hoàn tất: COD phải thành PAID.
        await settleCodPaymentIfFulfilled(tx, order, statusesAfter, now);
      }

      const updated = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: ORDER_DETAIL_SELECT,
      });

      return {
        order: toOrderDetailDto(updated),
        eventPayload: {
          orderId: order.id,
          sellerOrderId: target.id,
          sellerOrderCode: target.code,
          customerId: order.customerId,
          storeName: target.store.name,
          status: SellerOrderStatus.CANCELLED,
          reason: cancelReason,
        } satisfies SellerOrderStatusChangedEvent,
      };
    });

    this.events.emit(
      DomainEvent.SELLER_ORDER_STATUS_CHANGED,
      txResult.eventPayload,
    );

    return txResult.order;
  }

  async confirmReceived(
    userId: string,
    orderId: string,
    sellerOrderId: string,
  ): Promise<OrderDetailDto> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;

      const order = await tx.order.findFirst({
        where: { id: orderId, customerId: userId },
        select: {
          id: true,
          customerId: true,
          status: true,
          paymentMethod: true,
          payments: { select: { id: true, status: true, paidAt: true } },
          sellerOrders: {
            select: {
              id: true,
              code: true,
              status: true,
              store: { select: { name: true } },
              items: { select: { productId: true, quantity: true } },
            },
          },
        },
      });

      if (!order) {
        throw orderNotFound();
      }

      const target = order.sellerOrders.find((so) => so.id === sellerOrderId);
      if (!target) {
        throw orderNotFound();
      }

      if (target.status !== SellerOrderStatus.DELIVERED) {
        throw invalidTransition(
          `Chỉ có thể xác nhận đã nhận hàng khi kiện hàng ở trạng thái "Đã giao" (hiện tại: ${statusLabel(target.status)})`,
        );
      }

      const now = new Date();
      const sellerOrderUpdate = await tx.sellerOrder.updateMany({
        where: {
          id: target.id,
          status: SellerOrderStatus.DELIVERED,
        },
        data: {
          status: SellerOrderStatus.COMPLETED,
          completedAt: now,
        },
      });
      if (sellerOrderUpdate.count !== 1) {
        throw invalidTransition(
          `Chỉ có thể xác nhận đã nhận hàng khi kiện hàng ở trạng thái "Đã giao" (hiện tại: ${statusLabel(target.status)})`,
        );
      }

      const qtyByProduct = new Map<string, number>();
      for (const item of target.items) {
        qtyByProduct.set(
          item.productId,
          (qtyByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
      for (const [productId, qty] of qtyByProduct.entries()) {
        if (qty > 0) {
          await tx.product.update({
            where: { id: productId },
            data: { soldCount: { increment: qty } },
          });
        }
      }

      const updatedStatuses = order.sellerOrders.map((so) =>
        so.id === target.id ? SellerOrderStatus.COMPLETED : so.status,
      );
      const nextOrderStatus = computeOrderStatus(order.status, updatedStatuses);
      if (nextOrderStatus !== order.status) {
        await tx.order.updateMany({
          where: { id: order.id, status: order.status },
          data: { status: nextOrderStatus },
        });
      }

      await settleCodPaymentIfFulfilled(tx, order, updatedStatuses, now);

      const updated = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: ORDER_DETAIL_SELECT,
      });

      return {
        order: toOrderDetailDto(updated),
        eventPayload: {
          orderId: order.id,
          sellerOrderId: target.id,
          sellerOrderCode: target.code,
          customerId: order.customerId,
          storeName: target.store.name,
          status: SellerOrderStatus.COMPLETED,
        } satisfies SellerOrderStatusChangedEvent,
      };
    });

    this.events.emit(
      DomainEvent.SELLER_ORDER_STATUS_CHANGED,
      txResult.eventPayload,
    );

    return txResult.order;
  }

  // ===========================================================================
  // SELLER ORDERS
  // ===========================================================================

  async listSellerOrders(
    storeId: string,
    query: QuerySellerOrdersDto,
  ): Promise<Paginated<SellerOrderDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.SellerOrderWhereInput = {
      storeId,
      order: { status: { not: OrderStatus.PENDING_PAYMENT } },
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: 'insensitive' } },
              { order: { code: { contains: query.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.sellerOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: SELLER_ORDER_SELECT,
      }),
      this.prisma.sellerOrder.count({ where }),
    ]);

    return Paginated.of(rows.map(toSellerOrderDto), page, limit, total);
  }

  async getSellerOrder(
    storeId: string,
    sellerOrderId: string,
  ): Promise<SellerOrderDto> {
    const row = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, storeId },
      select: SELLER_ORDER_SELECT,
    });
    if (!row) {
      throw orderNotFound();
    }
    return toSellerOrderDto(row);
  }

  async updateSellerOrderStatus(
    storeId: string,
    sellerOrderId: string,
    dto: UpdateSellerOrderStatusDto,
  ): Promise<SellerOrderDto> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      const orderRef = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, storeId },
        select: { orderId: true },
      });
      if (!orderRef) {
        throw orderNotFound();
      }

      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderRef.orderId}::uuid FOR UPDATE`;

      const existing = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, storeId },
        select: {
          id: true,
          code: true,
          status: true,
          store: { select: { name: true } },
          items: { select: { variantId: true, quantity: true } },
          order: {
            select: {
              id: true,
              customerId: true,
              status: true,
              paymentMethod: true,
              sellerOrders: { select: { id: true, status: true } },
              payments: { select: { id: true, status: true, paidAt: true } },
            },
          },
        },
      });

      if (!existing) {
        throw orderNotFound();
      }

      const targetStatus = dto.status as unknown as SellerOrderStatus;
      const now = new Date();
      const updateData: Prisma.SellerOrderUpdateManyMutationInput = {
        status: targetStatus,
      };

      if (targetStatus === SellerOrderStatus.CONFIRMED) {
        if (existing.status !== SellerOrderStatus.PENDING) {
          throw invalidTransition(
            `Không thể chuyển trạng thái từ ${statusLabel(existing.status)} sang ${statusLabel('CONFIRMED')}`,
          );
        }
        if (existing.order.status === OrderStatus.PENDING_PAYMENT) {
          throw new AppException(
            ErrorCode.ORDER_NOT_PAID,
            'Đơn hàng thanh toán trực tuyến chưa được thanh toán',
            HttpStatus.CONFLICT,
          );
        }
        if (existing.order.status !== OrderStatus.PROCESSING) {
          throw invalidTransition(
            `Không thể xác nhận đơn hàng đang ở trạng thái ${statusLabel(existing.order.status)}`,
          );
        }
        updateData.confirmedAt = now;
      } else if (targetStatus === SellerOrderStatus.SHIPPING) {
        if (existing.status !== SellerOrderStatus.CONFIRMED) {
          throw invalidTransition(
            `Không thể chuyển trạng thái từ ${statusLabel(existing.status)} sang ${statusLabel('SHIPPING')}`,
          );
        }
        updateData.shippedAt = now;
      } else if (targetStatus === SellerOrderStatus.DELIVERED) {
        if (existing.status !== SellerOrderStatus.SHIPPING) {
          throw invalidTransition(
            `Không thể chuyển trạng thái từ ${statusLabel(existing.status)} sang ${statusLabel('DELIVERED')}`,
          );
        }
        updateData.deliveredAt = now;
      } else if (targetStatus === SellerOrderStatus.CANCELLED) {
        if (
          existing.status !== SellerOrderStatus.PENDING &&
          existing.status !== SellerOrderStatus.CONFIRMED
        ) {
          throw invalidTransition(
            `Không thể hủy kiện hàng đang ở trạng thái ${statusLabel(existing.status)}`,
          );
        }
        if (existing.order.status === OrderStatus.PENDING_PAYMENT) {
          // Đơn online chưa trả tiền: hủy ở đây sẽ hoàn kho trong khi khách vẫn
          // đang thanh toán ở cổng. Để khách tự hủy hoặc chờ job hết hạn.
          throw new AppException(
            ErrorCode.ORDER_NOT_PAID,
            'Đơn hàng thanh toán trực tuyến chưa được thanh toán, chờ khách hủy hoặc hết hạn thanh toán',
            HttpStatus.CONFLICT,
          );
        }
        const reason = dto.reason?.trim();
        if (!reason) {
          throw new AppException(
            ErrorCode.VALIDATION_ERROR,
            'Dữ liệu đầu vào không hợp lệ',
            HttpStatus.BAD_REQUEST,
            [{ field: 'reason', message: 'Lý do hủy đơn hàng là bắt buộc' }],
          );
        }
        updateData.cancelReason = reason;
        updateData.cancelledAt = now;
      } else {
        throw invalidTransition(
          `Chuyển trạng thái sang ${targetStatus} không hợp lệ`,
        );
      }

      const sellerOrderUpdate = await tx.sellerOrder.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
        },
        data: updateData,
      });
      if (sellerOrderUpdate.count !== 1) {
        throw invalidTransition(
          `Trạng thái kiện hàng đã thay đổi, không thể chuyển sang ${targetStatus}`,
        );
      }

      const statusesAfter = existing.order.sellerOrders.map((so) =>
        so.id === existing.id ? targetStatus : so.status,
      );

      if (targetStatus === SellerOrderStatus.DELIVERED) {
        // Kiện cuối cùng được giao: COD thành PAID (doc 03 mục 6.10).
        await settleCodPaymentIfFulfilled(
          tx,
          existing.order,
          statusesAfter,
          now,
        );
      }

      if (targetStatus === SellerOrderStatus.CANCELLED) {
        if (existing.items.length > 0) {
          await this.inventory.increaseMany(tx, existing.items);
        }

        const nextOrderStatus = computeOrderStatus(
          existing.order.status,
          statusesAfter,
        );
        if (nextOrderStatus !== existing.order.status) {
          await tx.order.updateMany({
            where: { id: existing.order.id, status: existing.order.status },
            data: { status: nextOrderStatus },
          });
        }
        await releaseVoucherRedemptions(tx, existing.order.id, now);

        const paidPayment = findPaymentToRefund(existing.order.payments);
        if (paidPayment) {
          await tx.payment.updateMany({
            where: { id: paidPayment.id, status: paidPayment.status },
            data: { status: PaymentStatus.REFUND_PENDING },
          });
        } else if (
          nextOrderStatus === OrderStatus.CANCELLED &&
          existing.order.paymentMethod === PaymentMethod.COD
        ) {
          await tx.payment.updateMany({
            where: {
              orderId: existing.order.id,
              status: PaymentStatus.PENDING,
            },
            data: { status: PaymentStatus.CANCELLED },
          });
        } else {
          // Hủy kiện cuối cùng chưa giao có thể làm cả đơn hoàn tất: COD phải thành PAID.
          await settleCodPaymentIfFulfilled(
            tx,
            existing.order,
            statusesAfter,
            now,
          );
        }
      }

      const updated = await tx.sellerOrder.findUniqueOrThrow({
        where: { id: existing.id },
        select: SELLER_ORDER_SELECT,
      });

      return {
        sellerOrder: toSellerOrderDto(updated),
        eventPayload: {
          orderId: existing.order.id,
          sellerOrderId: existing.id,
          sellerOrderCode: existing.code,
          customerId: existing.order.customerId,
          storeName: existing.store.name,
          status: targetStatus,
          ...(targetStatus === SellerOrderStatus.CANCELLED
            ? { reason: updateData.cancelReason as string }
            : {}),
        } satisfies SellerOrderStatusChangedEvent,
      };
    });

    this.events.emit(
      DomainEvent.SELLER_ORDER_STATUS_CHANGED,
      txResult.eventPayload,
    );

    return txResult.sellerOrder;
  }

  /** Không gửi mã thì không đọc bảng voucher. */
  private resolveVouchers(
    db: Prisma.TransactionClient,
    userId: string,
    codes: string[] | undefined,
    groups: StoreGroup[],
    now = new Date(),
  ): Promise<CheckoutVouchers> {
    if (!codes || codes.length === 0) {
      return Promise.resolve(NO_VOUCHERS);
    }
    return this.vouchers.resolveForCheckout(
      db,
      userId,
      codes,
      groups.map((g) => g.store.id),
      now,
    );
  }
}

export function computeOrderStatus(
  currentStatus: OrderStatus,
  sellerOrderStatuses: SellerOrderStatus[],
): OrderStatus {
  if (sellerOrderStatuses.length === 0) {
    return currentStatus;
  }

  if (sellerOrderStatuses.every((s) => s === SellerOrderStatus.CANCELLED)) {
    return OrderStatus.CANCELLED;
  }

  const allTerminal = sellerOrderStatuses.every(
    (s) =>
      s === SellerOrderStatus.COMPLETED || s === SellerOrderStatus.CANCELLED,
  );
  const hasCompleted = sellerOrderStatuses.some(
    (s) => s === SellerOrderStatus.COMPLETED,
  );
  if (allTerminal && hasCompleted) {
    return OrderStatus.COMPLETED;
  }

  return currentStatus;
}

function validateCartItemsForOrder(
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
type StoreGroup = Pick<
  OrderPreviewGroupDto,
  'store' | 'items' | 'subtotal' | 'shippingFee' | 'total'
>;

function groupCartItemsByStore(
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

function toPricingInput(groups: StoreGroup[]) {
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

function toOrderPreviewDto(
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

function generateOrderCode(): string {
  const gmt7 = new Date(Date.now() + GMT7_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${gmt7.getUTCFullYear()}${pad(gmt7.getUTCMonth() + 1)}${pad(gmt7.getUTCDate())}`;
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += ORDER_CODE_ALPHABET[bytes[i] % ORDER_CODE_ALPHABET.length];
  }
  return `ORD-${ymd}-${suffix}`;
}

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

function toOrderDetailDto(order: OrderDetailRecord): OrderDetailDto {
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

function toSellerOrderDto(row: SellerOrderRecord): SellerOrderDto {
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

function orderNotFound(): AppException {
  return new AppException(
    ErrorCode.ORDER_NOT_FOUND,
    'Không tìm thấy đơn hàng',
    HttpStatus.NOT_FOUND,
  );
}

function invalidTransition(message: string): AppException {
  return new AppException(
    ErrorCode.INVALID_STATUS_TRANSITION,
    message,
    HttpStatus.CONFLICT,
  );
}
