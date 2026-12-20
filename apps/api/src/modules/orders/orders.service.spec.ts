import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { ErrorCode } from '../../common/errors/error-codes';
import { DomainEvent } from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { QueryOrdersDto } from './dto/order.dto';
import { OrdersService } from './orders.service';
import { SellerOrderTransitionsService } from './seller-order-transitions.service';

describe('OrdersService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let inventory: DeepMockProxy<InventoryService>;
  let events: DeepMockProxy<EventEmitter2>;
  let service: OrdersService;

  const userId = 'user-1';

  const makeOrderDetailRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'order-1',
    code: 'ORD-20261208-ABC123',
    status: OrderStatus.PROCESSING,
    paymentMethod: PaymentMethod.COD,
    shippingName: 'Nguyễn Văn A',
    shippingPhone: '0901234567',
    shippingAddress: '12 Tạ Quang Bửu, Bách Khoa, Hai Bà Trưng, Hà Nội',
    subtotal: 400000,
    shippingFee: 60000,
    shopDiscount: 0,
    platformDiscount: 0,
    total: 460000,
    note: null,
    createdAt: new Date('2026-12-08T08:00:00.000Z'),
    voucherRedemptions: [],
    payments: [
      {
        id: 'pay-1',
        status: PaymentStatus.PENDING,
        amount: 180000,
        expiresAt: null,
        paidAt: null,
        refunds: [],
      },
    ],
    sellerOrders: [
      {
        id: 'so-1',
        code: 'ORD-20261208-ABC123-1',
        status: SellerOrderStatus.PENDING,
        subtotal: 150000,
        shippingFee: 30000,
        shopDiscount: 0,
        platformDiscount: 0,
        total: 180000,
        cancelReason: null,
        confirmedAt: null,
        shippedAt: null,
        deliveredAt: null,
        completedAt: null,
        cancelledAt: null,
        store: { id: 'store-1', name: 'Store 1', slug: 'store-1' },
        items: [
          {
            id: 'oi-1',
            productId: 'prod-1',
            variantId: 'var-1',
            productName: 'Áo',
            variantName: 'Đỏ',
            sku: 'SKU-1',
            imageUrl: null,
            unitPrice: 150000,
            quantity: 1,
            lineTotal: 150000,
            review: null,
          },
        ],
      },
    ],
    ...overrides,
  });
  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    inventory = mockDeep<InventoryService>();
    events = mockDeep<EventEmitter2>();
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    // Đơn không có voucher: không có lượt nào để trả khi hủy.
    prisma.voucherRedemption.findMany.mockResolvedValue([]);
    service = new OrdersService(
      prisma,
      inventory,
      events,
      new SellerOrderTransitionsService(prisma, inventory, events),
    );
  });

  describe('listCustomerOrders & getCustomerOrder', () => {
    it('should list customer orders paginated', async () => {
      prisma.order.findMany.mockResolvedValue([
        {
          id: 'order-1',
          code: 'ORD-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.COD,
          subtotal: 150000,
          shippingFee: 30000,
          total: 180000,
          createdAt: new Date(),
          _count: { sellerOrders: 1 },
          payments: [{ status: PaymentStatus.PENDING, expiresAt: null }],
        },
      ] as never);
      prisma.order.count.mockResolvedValue(1);

      const query = Object.assign(new QueryOrdersDto(), { page: 1, limit: 20 });
      const res = await service.listCustomerOrders(userId, query);

      expect(res.data[0].sellerOrderCount).toBe(1);
      expect(res.meta.total).toBe(1);
    });

    it('should throw 404 ORDER_NOT_FOUND when customer accesses another user order (IDOR)', async () => {
      prisma.order.findFirst.mockResolvedValue(null);

      await expect(
        service.getCustomerOrder('other-user', 'order-1'),
      ).rejects.toMatchObject({
        code: ErrorCode.ORDER_NOT_FOUND,
        status: 404,
      });
    });
  });

  describe('cancelOrder & cancelSellerOrder', () => {
    it('should cancel full order when all sellerOrders are PENDING and restore stock', async () => {
      prisma.order.findFirst.mockResolvedValueOnce({
        id: 'order-1',
        code: 'ORD-1',
        customerId: userId,
        status: OrderStatus.PROCESSING,
        payments: [{ id: 'pay-1', status: PaymentStatus.PAID }],
        sellerOrders: [
          {
            id: 'so-1',
            code: 'ORD-1-1',
            status: SellerOrderStatus.PENDING,
            store: { name: 'Store 1', seller: { userId: 'seller-1' } },
            items: [{ variantId: 'var-1', quantity: 2 }],
          },
        ],
      } as never);
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.findFirst.mockResolvedValueOnce(
        makeOrderDetailRow({ status: OrderStatus.CANCELLED }) as never,
      );

      const res = await service.cancelOrder(userId, 'order-1', {
        reason: 'Đổi ý',
      });

      expect(res.status).toBe(OrderStatus.CANCELLED);
      expect(inventory.increaseMany).toHaveBeenCalledWith(prisma, [
        { variantId: 'var-1', quantity: 2 },
      ]);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'pay-1', status: PaymentStatus.PAID },
        data: { status: PaymentStatus.REFUND_PENDING },
      });
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.SELLER_ORDER_STATUS_CHANGED,
        expect.objectContaining({
          status: SellerOrderStatus.CANCELLED,
          changedBy: 'CUSTOMER',
          sellerUserId: 'seller-1',
        }),
      );
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_REFUND_REQUIRED,
        { orderId: 'order-1', orderCode: 'ORD-1' },
      );
    });

    it('should not involve the seller or an admin when an unpaid order is cancelled', async () => {
      prisma.order.findFirst.mockResolvedValueOnce({
        id: 'order-1',
        code: 'ORD-1',
        customerId: userId,
        status: OrderStatus.PENDING_PAYMENT,
        payments: [{ id: 'pay-1', status: PaymentStatus.PENDING }],
        sellerOrders: [
          {
            id: 'so-1',
            code: 'ORD-1-1',
            status: SellerOrderStatus.PENDING,
            store: { name: 'Store 1', seller: { userId: 'seller-1' } },
            items: [{ variantId: 'var-1', quantity: 2 }],
          },
        ],
      } as never);
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.findFirst.mockResolvedValueOnce(
        makeOrderDetailRow({ status: OrderStatus.CANCELLED }) as never,
      );

      await service.cancelOrder(userId, 'order-1', {});

      expect(events.emit).toHaveBeenCalledTimes(1);
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.SELLER_ORDER_STATUS_CHANGED,
        expect.objectContaining({ sellerUserId: null }),
      );
    });

    it('should throw 409 and NOT restore stock if cancelOrder loses conditional update race', async () => {
      prisma.order.findFirst.mockResolvedValue({
        id: 'order-1',
        customerId: userId,
        status: OrderStatus.PROCESSING,
        payments: [],
        sellerOrders: [
          {
            id: 'so-1',
            code: 'ORD-1-1',
            status: SellerOrderStatus.PENDING,
            store: { name: 'Store 1', seller: { userId: 'seller-1' } },
            items: [{ variantId: 'var-1', quantity: 2 }],
          },
        ],
      } as never);
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.cancelOrder(userId, 'order-1', { reason: 'Đổi ý' }),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_STATUS_TRANSITION,
        status: 409,
      });
      expect(inventory.increaseMany).not.toHaveBeenCalled();
    });
  });

  describe('cancelSellerOrder & confirmReceived', () => {
    const mockPackage = (status: SellerOrderStatus, orderStatus: OrderStatus) =>
      prisma.sellerOrder.findFirst.mockResolvedValue({
        id: 'so-1',
        orderId: 'order-1',
        status,
        order: { id: 'order-1', status: orderStatus },
      } as never);

    it.each([
      [
        'an unpaid order',
        SellerOrderStatus.PENDING,
        OrderStatus.PENDING_PAYMENT,
      ],
      [
        'a confirmed package',
        SellerOrderStatus.CONFIRMED,
        OrderStatus.PROCESSING,
      ],
      [
        'a shipping package',
        SellerOrderStatus.SHIPPING,
        OrderStatus.PROCESSING,
      ],
    ])('should refuse to cancel %s', async (_label, status, orderStatus) => {
      mockPackage(status, orderStatus);

      await expect(
        service.cancelSellerOrder(userId, 'order-1', 'so-1', {}),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_STATUS_TRANSITION,
        status: 409,
      });
      expect(prisma.sellerOrder.updateMany).not.toHaveBeenCalled();
    });

    it('should refuse to confirm a package that has not been delivered', async () => {
      mockPackage(SellerOrderStatus.SHIPPING, OrderStatus.PROCESSING);

      await expect(
        service.confirmReceived(userId, 'order-1', 'so-1'),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_STATUS_TRANSITION,
        status: 409,
      });
    });

    it('should only look for packages of the customer (IDOR)', async () => {
      prisma.sellerOrder.findFirst.mockResolvedValue(null);

      await expect(
        service.confirmReceived('other-user', 'order-1', 'so-1'),
      ).rejects.toMatchObject({ code: ErrorCode.ORDER_NOT_FOUND, status: 404 });
      expect(prisma.sellerOrder.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'so-1',
            orderId: 'order-1',
            order: { customerId: 'other-user' },
          },
        }),
      );
    });
  });
});
