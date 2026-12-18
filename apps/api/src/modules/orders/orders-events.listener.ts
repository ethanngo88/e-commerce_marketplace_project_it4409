import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  DomainEvent,
  PaymentExpiredEvent,
  PaymentSucceededEvent,
} from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentStatus,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { releaseVoucherRedemptions } from '../vouchers/voucher-redemption.helpers';

@Injectable()
export class OrdersEventsListener {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
  ) {}

  @OnEvent(DomainEvent.PAYMENT_SUCCEEDED)
  async handlePaymentSucceeded(payload: PaymentSucceededEvent): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.order.updateMany({
        where: {
          id: payload.orderId,
          status: OrderStatus.PENDING_PAYMENT,
        },
        data: {
          status: OrderStatus.PROCESSING,
        },
      });
    });
  }

  @OnEvent(DomainEvent.PAYMENT_EXPIRED)
  async handlePaymentExpired(payload: PaymentExpiredEvent): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${payload.orderId}::uuid FOR UPDATE`;

      const orderUpdate = await tx.order.updateMany({
        where: {
          id: payload.orderId,
          status: OrderStatus.PENDING_PAYMENT,
          payments: {
            none: { status: PaymentStatus.PAID },
          },
        },
        data: { status: OrderStatus.CANCELLED },
      });

      if (orderUpdate.count === 0) {
        return;
      }

      const pendingSellerOrders = await tx.sellerOrder.findMany({
        where: {
          orderId: payload.orderId,
          status: SellerOrderStatus.PENDING,
        },
        select: {
          id: true,
          items: { select: { variantId: true, quantity: true } },
        },
      });

      if (pendingSellerOrders.length > 0) {
        const now = new Date();
        await tx.sellerOrder.updateMany({
          where: {
            id: { in: pendingSellerOrders.map((so) => so.id) },
            status: SellerOrderStatus.PENDING,
          },
          data: {
            status: SellerOrderStatus.CANCELLED,
            cancelReason: 'Hết hạn thanh toán',
            cancelledAt: now,
          },
        });

        const itemsToRestore = pendingSellerOrders.flatMap((so) => so.items);
        if (itemsToRestore.length > 0) {
          await this.inventory.increaseMany(tx, itemsToRestore);
        }
      }

      // Đơn đã chuyển CANCELLED: trả lại lượt dùng voucher của sàn và của các shop.
      await releaseVoucherRedemptions(tx, payload.orderId);
    });
  }
}
