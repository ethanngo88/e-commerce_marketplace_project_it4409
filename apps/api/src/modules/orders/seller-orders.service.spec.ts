import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  OrderStatus,
  PaymentMethod,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { QuerySellerOrdersDto, SellerTargetOrderStatus } from './dto/order.dto';
import {
  SellerOrderChange,
  SellerOrderTransitionsService,
} from './seller-order-transitions.service';
import { SellerOrdersService } from './seller-orders.service';

describe('SellerOrdersService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: SellerOrdersService;
  let change: SellerOrderChange | undefined;
  let sellerOrder: {
    status: SellerOrderStatus;
    order: { status: OrderStatus };
  };

  const makeSellerOrderRow = (status: SellerOrderStatus) => ({
    id: 'so-1',
    code: 'ORD-1-1',
    status,
    subtotal: 150000,
    shippingFee: 30000,
    shopDiscount: 0,
    platformDiscount: 0,
    total: 180000,
    voucherRedemptions: [],
    cancelReason: null,
    confirmedAt: null,
    shippedAt: null,
    deliveredAt: null,
    completedAt: null,
    cancelledAt: null,
    createdAt: new Date(),
    order: {
      code: 'ORD-1',
      paymentMethod: PaymentMethod.COD,
      shippingName: 'Nguyễn Văn A',
      shippingPhone: '0901234567',
      shippingAddress: 'Hà Nội',
      note: null,
    },
    store: { id: 'store-1', name: 'Store 1', slug: 'store-1' },
    items: [],
  });

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    change = undefined;
    sellerOrder = {
      status: SellerOrderStatus.PENDING,
      order: { status: OrderStatus.PROCESSING },
    };
    const transitions = mockDeep<SellerOrderTransitionsService>();
    transitions.run.mockImplementation((_where, changedBy, decide) => {
      expect(changedBy).toBe('SELLER');
      change = decide(sellerOrder as never);
      return Promise.resolve();
    });
    service = new SellerOrdersService(prisma, transitions);
    prisma.sellerOrder.findFirst.mockResolvedValue(
      makeSellerOrderRow(SellerOrderStatus.PENDING) as never,
    );
  });

  it('should filter out PENDING_PAYMENT orders in listSellerOrders', async () => {
    prisma.sellerOrder.findMany.mockResolvedValue([
      makeSellerOrderRow(SellerOrderStatus.PENDING),
    ] as never);
    prisma.sellerOrder.count.mockResolvedValue(1);

    const query = Object.assign(new QuerySellerOrdersDto(), {
      page: 1,
      limit: 20,
    });
    const res = await service.list('store-1', query);

    expect(res.data).toHaveLength(1);
    expect(prisma.sellerOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storeId: 'store-1',
          order: { status: { not: OrderStatus.PENDING_PAYMENT } },
        }),
      }),
    );
  });

  it.each([
    [SellerOrderStatus.PENDING, SellerTargetOrderStatus.CONFIRMED],
    [SellerOrderStatus.CONFIRMED, SellerTargetOrderStatus.SHIPPING],
    [SellerOrderStatus.SHIPPING, SellerTargetOrderStatus.DELIVERED],
  ])('should move %s to %s', async (from, to) => {
    sellerOrder.status = from;
    await service.updateStatus('store-1', 'so-1', { status: to });
    expect(change).toEqual({ status: to });
  });

  it.each([
    [SellerOrderStatus.PENDING, SellerTargetOrderStatus.SHIPPING],
    [SellerOrderStatus.DELIVERED, SellerTargetOrderStatus.CONFIRMED],
    [SellerOrderStatus.DELIVERED, SellerTargetOrderStatus.CANCELLED],
    [SellerOrderStatus.CANCELLED, SellerTargetOrderStatus.CONFIRMED],
  ])('should refuse to move %s to %s', async (from, to) => {
    sellerOrder.status = from;
    await expect(
      service.updateStatus('store-1', 'so-1', { status: to, reason: 'x' }),
    ).rejects.toMatchObject({
      code: ErrorCode.INVALID_STATUS_TRANSITION,
      status: 409,
    });
  });

  it.each([
    SellerTargetOrderStatus.CONFIRMED,
    SellerTargetOrderStatus.CANCELLED,
  ])('should refuse %s while the online order is unpaid', async (status) => {
    sellerOrder.order.status = OrderStatus.PENDING_PAYMENT;
    await expect(
      service.updateStatus('store-1', 'so-1', { status, reason: 'Hết hàng' }),
    ).rejects.toMatchObject({ code: ErrorCode.ORDER_NOT_PAID, status: 409 });
  });

  it('should require a reason when the seller cancels', async () => {
    const status = SellerTargetOrderStatus.CANCELLED;
    await expect(
      service.updateStatus('store-1', 'so-1', { status, reason: '  ' }),
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR, status: 400 });

    await service.updateStatus('store-1', 'so-1', {
      status,
      reason: ' Hết hàng ',
    });
    expect(change).toEqual({ status, reason: 'Hết hàng' });
  });
});
