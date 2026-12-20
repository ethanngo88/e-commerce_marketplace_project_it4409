import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import {
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RefundsService } from '../payments/refunds.service';
import { AdminPaymentsService } from './admin-payments.service';
import { AdminPaymentsQueryDto } from './dto/admin-query.dto';

describe('AdminPaymentsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: AdminPaymentsService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation((async (fn: unknown) => {
      if (typeof fn === 'function') {
        return (fn as (tx: PrismaService) => Promise<unknown>)(prisma);
      }
      return [];
    }) as never);
    service = new AdminPaymentsService(prisma, mockDeep<RefundsService>());
  });

  it('should show how much was refunded and how much is still owed', async () => {
    prisma.payment.findMany.mockResolvedValue([
      {
        id: 'pay-1',
        orderId: 'ord-1',
        method: PaymentMethod.VNPAY,
        amount: 330000,
        status: PaymentStatus.REFUND_PENDING,
        providerTxnId: 'TXN-1',
        expiresAt: null,
        paidAt: new Date(),
        createdAt: new Date(),
        refunds: [
          { id: 'rf-2', amount: 200000, status: RefundStatus.FAILED },
          { id: 'rf-1', amount: 130000, status: RefundStatus.SUCCEEDED },
        ],
        order: {
          code: 'ORD-001',
          sellerOrders: [
            { status: SellerOrderStatus.CANCELLED, total: 130000 },
            { status: SellerOrderStatus.CANCELLED, total: 200000 },
          ],
          payments: [
            {
              id: 'pay-1',
              status: PaymentStatus.REFUND_PENDING,
              paidAt: new Date(),
            },
          ],
        },
      } as never,
    ]);
    prisma.payment.count.mockResolvedValue(1);

    const list = await service.listPayments(
      Object.assign(new AdminPaymentsQueryDto(), {
        status: PaymentStatus.REFUND_PENDING,
      }),
    );

    expect(list.data[0]).toMatchObject({
      orderCode: 'ORD-001',
      refundableAmount: 330000,
      refundedAmount: 130000,
      outstandingAmount: 200000,
    });
    expect(list.data[0].refunds).toHaveLength(2);
  });
});
