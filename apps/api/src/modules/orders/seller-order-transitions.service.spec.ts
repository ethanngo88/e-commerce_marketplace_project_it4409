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
import { computeOrderStatus } from './order-transaction.helpers';
import {
  assertCancellableByStaff,
  SellerOrderTransitionsService,
} from './seller-order-transitions.service';

const { PENDING, CONFIRMED, SHIPPING, DELIVERED, COMPLETED, CANCELLED } =
  SellerOrderStatus;
const REASON = 'Hết hàng';

describe('SellerOrderTransitionsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let inventory: DeepMockProxy<InventoryService>;
  let events: DeepMockProxy<EventEmitter2>;
  let service: SellerOrderTransitionsService;

  /** Kiện `so-1` đang ở `status`, cùng đơn với các kiện có trạng thái `others`. */
  const mockPackage = (
    status: SellerOrderStatus,
    others: SellerOrderStatus[] = [],
    payment: { method: PaymentMethod; status: PaymentStatus } = {
      method: PaymentMethod.COD,
      status: PaymentStatus.PENDING,
    },
  ) =>
    prisma.sellerOrder.findFirst.mockResolvedValue({
      id: 'so-1',
      code: 'ORD-1-1',
      orderId: 'order-1',
      status,
      store: { name: 'Shop An', seller: { userId: 'seller-1' } },
      items: [
        { variantId: 'var-1', productId: 'prod-1', quantity: 2 },
        { variantId: 'var-2', productId: 'prod-1', quantity: 1 },
      ],
      order: {
        id: 'order-1',
        code: 'ORD-1',
        customerId: 'customer-1',
        status: OrderStatus.PROCESSING,
        paymentMethod: payment.method,
        sellerOrders: [
          { id: 'so-1', status },
          ...others.map((other, i) => ({ id: `other-${i}`, status: other })),
        ],
        payments: [{ id: 'pay-1', status: payment.status, paidAt: null }],
      },
    } as never);

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    inventory = mockDeep<InventoryService>();
    events = mockDeep<EventEmitter2>();
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
    prisma.voucherRedemption.findMany.mockResolvedValue([]);
    prisma.payment.updateMany.mockResolvedValue({ count: 1 });
    service = new SellerOrderTransitionsService(prisma, inventory, events);
  });

  it('should lock the order, write the new status and emit the event', async () => {
    mockPackage(PENDING);
    await service.run({ id: 'so-1' }, 'CUSTOMER', () => ({
      status: CONFIRMED,
    }));

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.sellerOrder.updateMany).toHaveBeenCalledWith({
      where: { id: 'so-1', status: PENDING },
      data: { status: CONFIRMED, confirmedAt: expect.any(Date) },
    });
    expect(inventory.increaseMany).not.toHaveBeenCalled();
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    expect(events.emit).toHaveBeenCalledWith(
      DomainEvent.SELLER_ORDER_STATUS_CHANGED,
      {
        orderId: 'order-1',
        sellerOrderId: 'so-1',
        sellerOrderCode: 'ORD-1-1',
        customerId: 'customer-1',
        storeName: 'Shop An',
        status: CONFIRMED,
        changedBy: 'CUSTOMER',
        sellerUserId: 'seller-1',
      },
    );
  });

  it('should throw 404 when the package does not match', async () => {
    prisma.sellerOrder.findFirst.mockResolvedValue(null);
    await expect(
      service.run({ id: 'so-1', storeId: 'other' }, 'SELLER', () => ({
        status: CONFIRMED,
      })),
    ).rejects.toMatchObject({ code: ErrorCode.ORDER_NOT_FOUND, status: 404 });
  });

  it('should change nothing else when another request won the race', async () => {
    mockPackage(PENDING);
    prisma.sellerOrder.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.run({ id: 'so-1' }, 'CUSTOMER', () => ({
        status: CANCELLED,
        reason: REASON,
      })),
    ).rejects.toMatchObject({
      code: ErrorCode.INVALID_STATUS_TRANSITION,
      status: 409,
    });
    expect(inventory.increaseMany).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  describe('cancelling', () => {
    const cancel = () =>
      service.run({ id: 'so-1' }, 'CUSTOMER', () => ({
        status: CANCELLED,
        reason: REASON,
      }));

    it('should restore stock and leave an order with open packages alone', async () => {
      mockPackage(PENDING, [CONFIRMED]);
      await cancel();

      expect(inventory.increaseMany).toHaveBeenCalledWith(
        prisma,
        expect.arrayContaining([
          expect.objectContaining({ variantId: 'var-1', quantity: 2 }),
          expect.objectContaining({ variantId: 'var-2', quantity: 1 }),
        ]),
      );
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.SELLER_ORDER_STATUS_CHANGED,
        expect.objectContaining({ status: CANCELLED, reason: REASON }),
      );
    });

    it('should mark a paid online order for refund', async () => {
      mockPackage(PENDING, [SHIPPING], {
        method: PaymentMethod.VNPAY,
        status: PaymentStatus.PAID,
      });
      await cancel();

      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'pay-1', status: PaymentStatus.PAID },
        data: { status: PaymentStatus.REFUND_PENDING },
      });
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_REFUND_REQUIRED,
        { orderId: 'order-1', orderCode: 'ORD-1' },
      );
    });

    it('should close the order and its COD payment with the last package', async () => {
      mockPackage(CONFIRMED, [CANCELLED]);
      await cancel();

      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'order-1', status: OrderStatus.PROCESSING },
        data: { status: OrderStatus.CANCELLED },
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId: 'order-1', status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CANCELLED },
      });
      expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('should complete the order and settle COD when every other package is done', async () => {
      mockPackage(PENDING, [COMPLETED]);
      await cancel();

      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'order-1', status: OrderStatus.PROCESSING },
        data: { status: OrderStatus.COMPLETED },
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'pay-1', status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.PAID, paidAt: expect.any(Date) },
      });
    });
  });

  it('should settle COD when the last open package is delivered', async () => {
    mockPackage(SHIPPING, [DELIVERED, CANCELLED]);
    await service.run({ id: 'so-1' }, 'CUSTOMER', () => ({
      status: DELIVERED,
    }));

    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: PaymentStatus.PENDING },
      data: { status: PaymentStatus.PAID, paidAt: expect.any(Date) },
    });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('should count sold items once per product when a package is completed', async () => {
    mockPackage(DELIVERED);
    await service.run({ id: 'so-1' }, 'CUSTOMER', () => ({
      status: COMPLETED,
    }));

    expect(prisma.product.update).toHaveBeenCalledTimes(1);
    expect(prisma.product.update).toHaveBeenCalledWith({
      where: { id: 'prod-1' },
      data: { soldCount: { increment: 3 } },
    });
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', status: OrderStatus.PROCESSING },
      data: { status: OrderStatus.COMPLETED },
    });
  });

  it.each([
    [PENDING, OrderStatus.PROCESSING, null],
    [CONFIRMED, OrderStatus.PROCESSING, null],
    [PENDING, OrderStatus.PENDING_PAYMENT, ErrorCode.ORDER_NOT_PAID],
    [SHIPPING, OrderStatus.PROCESSING, ErrorCode.INVALID_STATUS_TRANSITION],
    [CANCELLED, OrderStatus.CANCELLED, ErrorCode.INVALID_STATUS_TRANSITION],
  ])(
    'staff cancelling a %s package of a %s order: %s',
    (status, order, code) => {
      const check = () =>
        assertCancellableByStaff({ status, order: { status: order } } as never);
      if (code) {
        expect(check).toThrow(expect.objectContaining({ code }));
      } else {
        expect(check).not.toThrow();
      }
    },
  );

  it.each([
    [[], OrderStatus.PROCESSING],
    [[CANCELLED, CANCELLED], OrderStatus.CANCELLED],
    [[COMPLETED, CANCELLED], OrderStatus.COMPLETED],
    [[COMPLETED, DELIVERED], OrderStatus.PROCESSING],
  ])('order with packages %j is %s', (statuses, expected) => {
    expect(computeOrderStatus(OrderStatus.PROCESSING, statuses)).toBe(expected);
  });
});
