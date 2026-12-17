import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { OrderStatus, SellerOrderStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersEventsListener } from './orders-events.listener';

describe('OrdersEventsListener', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let inventory: DeepMockProxy<InventoryService>;
  let listener: OrdersEventsListener;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    inventory = mockDeep<InventoryService>();
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    prisma.$queryRaw.mockResolvedValue([{ id: 'order-1' }] as never);
    inventory.increaseMany.mockResolvedValue(undefined);
    prisma.voucherRedemption.findMany.mockResolvedValue([]);
    listener = new OrdersEventsListener(prisma, inventory);
  });

  it('should transition PENDING_PAYMENT order to PROCESSING on payment.succeeded', async () => {
    prisma.order.updateMany.mockResolvedValue({ count: 1 });

    await listener.handlePaymentSucceeded({
      paymentId: 'pay-1',
      orderId: 'order-1',
      orderCode: 'ORD-1',
      customerId: 'user-1',
      amount: 100000,
    });

    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', status: OrderStatus.PENDING_PAYMENT },
      data: { status: OrderStatus.PROCESSING },
    });
  });

  it('should cancel PENDING_PAYMENT order, cancel PENDING sellerOrders, and restore inventory on payment.expired', async () => {
    prisma.order.updateMany.mockResolvedValue({ count: 1 });
    prisma.sellerOrder.findMany.mockResolvedValue([
      {
        id: 'so-1',
        items: [{ variantId: 'var-1', quantity: 2 }],
      },
    ] as never);
    prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });

    await listener.handlePaymentExpired({
      paymentId: 'pay-1',
      orderId: 'order-1',
      orderCode: 'ORD-1',
      customerId: 'user-1',
    });

    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'order-1',
        status: OrderStatus.PENDING_PAYMENT,
        payments: { none: { status: 'PAID' } },
      },
      data: { status: OrderStatus.CANCELLED },
    });
    expect(prisma.sellerOrder.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['so-1'] }, status: SellerOrderStatus.PENDING },
      data: expect.objectContaining({
        status: SellerOrderStatus.CANCELLED,
        cancelReason: 'Hết hạn thanh toán',
      }),
    });
    expect(inventory.increaseMany).toHaveBeenCalledWith(prisma, [
      { variantId: 'var-1', quantity: 2 },
    ]);
  });

  it('should do nothing on payment.expired when atomic order update count is 0 (concurrent/already paid)', async () => {
    prisma.order.updateMany.mockResolvedValue({ count: 0 });

    await listener.handlePaymentExpired({
      paymentId: 'pay-1',
      orderId: 'order-1',
      orderCode: 'ORD-1',
      customerId: 'user-1',
    });

    expect(prisma.sellerOrder.findMany).not.toHaveBeenCalled();
    expect(prisma.sellerOrder.updateMany).not.toHaveBeenCalled();
    expect(inventory.increaseMany).not.toHaveBeenCalled();
  });
});
