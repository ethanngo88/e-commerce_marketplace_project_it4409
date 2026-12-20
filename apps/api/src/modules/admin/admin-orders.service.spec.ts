import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SellerOrderTransitionsService } from '../orders/seller-order-transitions.service';
import { AdminOrdersService } from './admin-orders.service';
import { AdminOrdersQueryDto } from './dto/admin-query.dto';

describe('AdminOrdersService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let transitions: DeepMockProxy<SellerOrderTransitionsService>;
  let service: AdminOrdersService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation((async (fn: unknown) => {
      if (typeof fn === 'function') {
        return (fn as (tx: PrismaService) => Promise<unknown>)(prisma);
      }
      return [];
    }) as never);
    transitions = mockDeep<SellerOrderTransitionsService>();
    service = new AdminOrdersService(prisma, transitions);
  });

  it('should list orders and fetch order detail', async () => {
    prisma.order.findMany.mockResolvedValue([
      {
        id: 'ord-1',
        code: 'ORD-001',
        status: OrderStatus.PROCESSING,
        paymentMethod: PaymentMethod.VNPAY,
        subtotal: 300000,
        shippingFee: 30000,
        total: 330000,
        createdAt: new Date(),
        customer: { id: 'u-1', email: 'c@e.com', fullName: 'C' },
        _count: { sellerOrders: 2 },
        payments: [{ status: PaymentStatus.PAID }],
      } as never,
    ]);
    prisma.order.count.mockResolvedValue(1);

    const list = await service.listOrders(
      Object.assign(new AdminOrdersQueryDto(), {
        q: 'ORD-001',
        from: '2026-11-01',
        to: '2026-11-30',
      }),
    );
    expect(list.data[0].latestPaymentStatus).toBe(PaymentStatus.PAID);

    prisma.order.findUnique.mockResolvedValue({
      id: 'ord-1',
      code: 'ORD-001',
      status: OrderStatus.PROCESSING,
      paymentMethod: PaymentMethod.VNPAY,
      shippingName: 'C',
      shippingPhone: '0912345678',
      shippingAddress: 'HN',
      subtotal: 300000,
      shippingFee: 30000,
      total: 330000,
      note: null,
      createdAt: new Date(),
      customer: { id: 'u-1', email: 'c@e.com', fullName: 'C' },
      voucherRedemptions: [],
      sellerOrders: [
        { id: 'so-1', status: SellerOrderStatus.CANCELLED, total: 130000 },
        { id: 'so-2', status: SellerOrderStatus.SHIPPING, total: 200000 },
      ],
      payments: [
        {
          id: 'pay-1',
          orderId: 'ord-1',
          method: PaymentMethod.VNPAY,
          amount: 330000,
          status: PaymentStatus.PAID,
          providerTxnId: 'TXN-1',
          expiresAt: null,
          paidAt: new Date(),
          createdAt: new Date(),
          refunds: [],
        },
      ],
    } as never);

    const detail = await service.getOrderDetail('ord-1');
    expect(detail.payments[0].orderCode).toBe('ORD-001');
    // Mới hủy một kiện: chỉ hoàn tiền kiện đó, không hoàn cả 330.000đ.
    expect(detail.payments[0].refundableAmount).toBe(130000);
  });

  describe('changing a package', () => {
    const decideOn = async (
      status: SellerOrderStatus,
      action: () => Promise<unknown>,
    ) => {
      transitions.run.mockResolvedValue(undefined);
      await action();
      const [where, changedBy, decide] = transitions.run.mock.calls[0];
      expect(where).toEqual({ id: 'so-1' });
      expect(changedBy).toBe('ADMIN');
      return () =>
        decide({ status, order: { status: OrderStatus.PROCESSING } } as never);
    };

    it('should cancel with the reason of the admin', async () => {
      const decide = await decideOn(SellerOrderStatus.CONFIRMED, () =>
        service.cancelSellerOrder('so-1', { reason: 'Hết hàng' }),
      );
      expect(decide()).toEqual({
        status: SellerOrderStatus.CANCELLED,
        reason: 'Hết hàng',
      });
    });

    it('should complete only a delivered package', async () => {
      const complete = () => service.completeSellerOrder('so-1');
      const delivered = await decideOn(SellerOrderStatus.DELIVERED, complete);
      expect(delivered()).toEqual({ status: SellerOrderStatus.COMPLETED });

      transitions.run.mockClear();
      const shipping = await decideOn(SellerOrderStatus.SHIPPING, complete);
      expect(shipping).toThrow(
        expect.objectContaining({ code: 'INVALID_STATUS_TRANSITION' }),
      );
    });
  });
});
