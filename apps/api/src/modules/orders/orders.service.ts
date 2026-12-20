import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  DomainEvent,
  PaymentRefundRequiredEvent,
  SellerOrderStatusChangedEvent,
} from '../../common/events/domain-events';
import { Paginated } from '../../common/pagination/paginated';
import { statusLabel } from '../../common/utils/status-label';
import {
  OrderStatus,
  Prisma,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { releaseVoucherRedemptions } from '../vouchers/voucher-redemption.helpers';
import {
  CancelOrderDto,
  OrderDetailDto,
  OrderSummaryDto,
  QueryOrdersDto,
} from './dto/order.dto';
import {
  closePaymentsAfterCancel,
  lockOrder,
} from './order-transaction.helpers';
import { invalidTransition, orderNotFound } from './order.errors';
import { ORDER_DETAIL_SELECT, toOrderDetailDto } from './order.mapper';
import { SellerOrderTransitionsService } from './seller-order-transitions.service';

/** Đơn hàng phía khách mua (doc 05 mục 10.1). */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly events: EventEmitter2,
    private readonly transitions: SellerOrderTransitionsService,
  ) {}

  async listCustomerOrders(
    userId: string,
    query: QueryOrdersDto,
  ): Promise<Paginated<OrderSummaryDto>> {
    const { page, limit } = query;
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

  /** Hủy cả đơn: chỉ khi mọi kiện hàng còn chờ xác nhận. */
  async cancelOrder(
    userId: string,
    orderId: string,
    dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    const reason = dto.reason ?? 'Khách hàng hủy đơn hàng';

    const { order, refundRequired } = await this.prisma.$transaction(
      async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findFirst({
          where: { id: orderId, customerId: userId },
          select: {
            id: true,
            code: true,
            status: true,
            payments: { select: { id: true, status: true, paidAt: true } },
            sellerOrders: {
              select: {
                id: true,
                code: true,
                status: true,
                store: {
                  select: { name: true, seller: { select: { userId: true } } },
                },
                items: { select: { variantId: true, quantity: true } },
              },
            },
          },
        });
        if (!order) {
          throw orderNotFound();
        }

        const now = new Date();
        const cancelled = await tx.sellerOrder.updateMany({
          where: { orderId, status: SellerOrderStatus.PENDING },
          data: {
            status: SellerOrderStatus.CANCELLED,
            cancelReason: reason,
            cancelledAt: now,
          },
        });
        const closed = await tx.order.updateMany({
          where: {
            id: orderId,
            status: {
              in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PROCESSING],
            },
          },
          data: { status: OrderStatus.CANCELLED },
        });
        // Ném lỗi thì cả transaction được hủy, hai câu lệnh trên không để lại gì.
        if (
          cancelled.count !== order.sellerOrders.length ||
          closed.count !== 1
        ) {
          throw invalidTransition(
            'Chỉ có thể hủy toàn bộ đơn hàng khi tất cả kiện hàng còn chờ xác nhận',
          );
        }

        await this.inventory.increaseMany(
          tx,
          order.sellerOrders.flatMap((so) => so.items),
        );
        await releaseVoucherRedemptions(tx, orderId, now);
        const refundRequired = await closePaymentsAfterCancel(
          tx,
          order,
          OrderStatus.CANCELLED,
        );
        return { order, refundRequired };
      },
    );

    const unpaid = order.status === OrderStatus.PENDING_PAYMENT;
    for (const so of order.sellerOrders) {
      this.events.emit(DomainEvent.SELLER_ORDER_STATUS_CHANGED, {
        orderId,
        sellerOrderId: so.id,
        sellerOrderCode: so.code,
        customerId: userId,
        storeName: so.store.name,
        status: SellerOrderStatus.CANCELLED,
        reason,
        changedBy: 'CUSTOMER',
        sellerUserId: unpaid ? null : so.store.seller.userId,
      } satisfies SellerOrderStatusChangedEvent);
    }
    if (refundRequired) {
      this.events.emit(DomainEvent.PAYMENT_REFUND_REQUIRED, {
        orderId,
        orderCode: order.code,
      } satisfies PaymentRefundRequiredEvent);
    }
    return this.getCustomerOrder(userId, orderId);
  }

  async cancelSellerOrder(
    userId: string,
    orderId: string,
    sellerOrderId: string,
    dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    await this.transitions.run(
      { id: sellerOrderId, orderId, order: { customerId: userId } },
      'CUSTOMER',
      ({ status, order }) => {
        if (order.status === OrderStatus.PENDING_PAYMENT) {
          throw invalidTransition(
            'Đơn hàng chưa thanh toán chỉ hỗ trợ hủy toàn bộ đơn',
          );
        }
        if (status !== SellerOrderStatus.PENDING) {
          throw invalidTransition(
            `Không thể hủy kiện hàng đang ở trạng thái ${statusLabel(status)}`,
          );
        }
        return {
          status: SellerOrderStatus.CANCELLED,
          reason: dto.reason ?? 'Khách hàng hủy kiện hàng',
        };
      },
    );
    return this.getCustomerOrder(userId, orderId);
  }

  async confirmReceived(
    userId: string,
    orderId: string,
    sellerOrderId: string,
  ): Promise<OrderDetailDto> {
    await this.transitions.run(
      { id: sellerOrderId, orderId, order: { customerId: userId } },
      'CUSTOMER',
      ({ status }) => {
        if (status !== SellerOrderStatus.DELIVERED) {
          throw invalidTransition(
            `Chỉ có thể xác nhận đã nhận hàng khi kiện hàng ở trạng thái "Đã giao" (hiện tại: ${statusLabel(status)})`,
          );
        }
        return { status: SellerOrderStatus.COMPLETED };
      },
    );
    return this.getCustomerOrder(userId, orderId);
  }
}
