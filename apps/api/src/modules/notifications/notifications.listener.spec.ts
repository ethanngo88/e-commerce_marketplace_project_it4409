import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import {
  NotificationType,
  SellerOrderStatusChangedEvent,
} from '../../common/events/domain-events';
import { PrismaService } from '../../prisma/prisma.service';
import { FollowsService } from '../follows/follows.service';
import { NotificationsListener } from './notifications.listener';
import { NotificationsService } from './notifications.service';

describe('NotificationsListener', () => {
  let notifications: jest.Mocked<
    Pick<
      NotificationsService,
      'createSafe' | 'createManySafe' | 'createForAdminsSafe'
    >
  >;
  let prisma: DeepMockProxy<PrismaService>;
  let follows: { followerIdBatches: jest.Mock };
  let listener: NotificationsListener;

  beforeEach(() => {
    notifications = {
      createSafe: jest.fn().mockResolvedValue(undefined),
      createManySafe: jest.fn().mockResolvedValue(undefined),
      createForAdminsSafe: jest.fn().mockResolvedValue(undefined),
    };
    prisma = mockDeep<PrismaService>();
    prisma.sellerOrder.findMany.mockResolvedValue([]);
    follows = { followerIdBatches: jest.fn() };
    listener = new NotificationsListener(
      notifications as unknown as NotificationsService,
      follows as unknown as FollowsService,
      prisma,
    );
  });

  describe('product.published', () => {
    const payload = {
      productId: 'prod-1',
      productName: 'Áo thun',
      productSlug: 'ao-thun',
      storeId: 'store-1',
      storeName: 'An Fashion',
      storeSlug: 'an-fashion',
    };

    function batches(...lists: string[][]) {
      return (async function* () {
        for (const list of lists) {
          await Promise.resolve();
          yield list;
        }
      })();
    }

    it('should notify every follower, one createMany per batch', async () => {
      follows.followerIdBatches.mockReturnValue(
        batches(['u-1', 'u-2'], ['u-3']),
      );

      await listener.handleProductPublished(payload);

      expect(follows.followerIdBatches).toHaveBeenCalledWith('store-1');
      expect(notifications.createManySafe).toHaveBeenCalledTimes(2);
      expect(notifications.createManySafe).toHaveBeenNthCalledWith(1, [
        expect.objectContaining({
          userId: 'u-1',
          type: NotificationType.STORE_NEW_PRODUCT,
          title: 'An Fashion vừa đăng sản phẩm mới',
          data: {
            productId: 'prod-1',
            productSlug: 'ao-thun',
            storeId: 'store-1',
            storeSlug: 'an-fashion',
          },
        }),
        expect.objectContaining({ userId: 'u-2' }),
      ]);
      expect(notifications.createManySafe).toHaveBeenNthCalledWith(2, [
        expect.objectContaining({ userId: 'u-3' }),
      ]);
    });

    it('should do nothing when the store has no followers', async () => {
      follows.followerIdBatches.mockReturnValue(batches());

      await listener.handleProductPublished(payload);

      expect(notifications.createManySafe).not.toHaveBeenCalled();
    });

    it('should swallow errors while reading followers', async () => {
      follows.followerIdBatches.mockReturnValue(
        (async function* () {
          await Promise.resolve();
          yield* [] as string[][];
          throw new Error('db down');
        })(),
      );

      await expect(
        listener.handleProductPublished(payload),
      ).resolves.toBeUndefined();
    });
  });

  it('should create SELLER_APPROVED notification on seller.approved', async () => {
    await listener.handleSellerApproved({
      sellerId: 'seller-1',
      userId: 'user-1',
    });

    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: NotificationType.SELLER_APPROVED,
        data: { sellerId: 'seller-1' },
      }),
    );
  });

  it('should create SELLER_REJECTED notification with reason on seller.rejected', async () => {
    await listener.handleSellerRejected({
      sellerId: 'seller-1',
      userId: 'user-1',
      reason: 'Thiếu giấy phép kinh doanh',
    });

    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: NotificationType.SELLER_REJECTED,
        body: expect.stringContaining('Thiếu giấy phép kinh doanh'),
      }),
    );
  });

  it('should tell every admin about a new or resubmitted seller application', async () => {
    const payload = { sellerId: 'seller-1', storeName: 'Minh An Shop' };
    await listener.handleSellerSubmitted({ ...payload, resubmitted: false });
    expect(notifications.createForAdminsSafe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: NotificationType.ADMIN_SELLER_PENDING,
        body: expect.stringContaining('vừa đăng ký bán hàng'),
        data: payload,
      }),
    );

    await listener.handleSellerSubmitted({ ...payload, resubmitted: true });
    expect(notifications.createForAdminsSafe).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: expect.stringContaining('gửi lại') }),
    );
  });

  it('should create ORDER_NEW notifications for every seller on order.created', async () => {
    await listener.handleOrderCreated({
      orderId: 'order-1',
      orderCode: 'ORD-20261129-001',
      customerId: 'cust-1',
      awaitingPayment: false,
      sellerOrders: [
        {
          sellerOrderId: 'so-1',
          code: 'ORD-20261129-001-1',
          storeId: 'store-1',
          sellerUserId: 'seller-u1',
          total: 330000,
        },
        {
          sellerOrderId: 'so-2',
          code: 'ORD-20261129-001-2',
          storeId: 'store-2',
          sellerUserId: 'seller-u2',
          total: 500000,
        },
      ],
    });

    expect(notifications.createManySafe).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 'seller-u1',
        type: NotificationType.ORDER_NEW,
      }),
      expect.objectContaining({
        userId: 'seller-u2',
        type: NotificationType.ORDER_NEW,
      }),
    ]);
  });

  it('should announce an online order to sellers only once it is paid', async () => {
    await listener.handleOrderCreated({
      orderId: 'order-1',
      orderCode: 'ORD-001',
      customerId: 'cust-1',
      awaitingPayment: true,
      sellerOrders: [
        {
          sellerOrderId: 'so-1',
          code: 'ORD-001-1',
          storeId: 'store-1',
          sellerUserId: 'seller-u1',
          total: 330000,
        },
      ],
    });
    expect(notifications.createManySafe).not.toHaveBeenCalled();

    prisma.sellerOrder.findMany.mockResolvedValue([
      {
        id: 'so-1',
        code: 'ORD-001-1',
        storeId: 'store-1',
        total: 330000,
        store: { seller: { userId: 'seller-u1' } },
      },
    ] as never);
    await listener.handlePaymentSucceeded({
      paymentId: 'pay-1',
      orderId: 'order-1',
      orderCode: 'ORD-001',
      customerId: 'cust-1',
      amount: 330000,
    });
    expect(notifications.createManySafe).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 'seller-u1',
        type: NotificationType.ORDER_NEW,
        body: expect.stringContaining('khách đã thanh toán online'),
        data: expect.objectContaining({
          orderId: 'order-1',
          sellerOrderId: 'so-1',
        }),
      }),
    ]);
  });

  it('should swallow errors while reading the sellers of a paid order', async () => {
    prisma.sellerOrder.findMany.mockRejectedValue(new Error('db down'));
    await expect(
      listener.handlePaymentSucceeded({
        paymentId: 'pay-1',
        orderId: 'order-1',
        orderCode: 'ORD-001',
        customerId: 'cust-1',
        amount: 330000,
      }),
    ).resolves.toBeUndefined();
  });

  describe('telling the seller what others did to a package', () => {
    const change = (
      status: string,
      changedBy: SellerOrderStatusChangedEvent['changedBy'],
      sellerUserId: string | null = 'seller-u1',
    ) =>
      listener.handleSellerOrderStatusChanged({
        orderId: 'order-1',
        sellerOrderId: 'so-1',
        sellerOrderCode: 'ORD-001-1',
        customerId: 'cust-1',
        status,
        reason: status === 'CANCELLED' ? 'Đổi ý' : null,
        changedBy,
        sellerUserId,
      });
    const sellerMessages = () =>
      notifications.createSafe.mock.calls
        .map(([input]) => input)
        .filter(
          (input) => input.type === NotificationType.SELLER_ORDER_UPDATED,
        );

    it.each([
      ['CANCELLED', 'CUSTOMER', 'Khách hàng đã hủy'],
      ['CANCELLED', 'ADMIN', 'Quản trị viên đã hủy'],
      ['COMPLETED', 'CUSTOMER', 'Khách hàng đã xác nhận nhận được'],
      ['COMPLETED', 'ADMIN', 'Quản trị viên đã đánh dấu hoàn tất'],
    ] as const)('should report %s by %s', async (status, by, text) => {
      await change(status, by);
      expect(sellerMessages()).toEqual([
        expect.objectContaining({
          userId: 'seller-u1',
          body: expect.stringContaining(`${text} kiện hàng #ORD-001-1.`),
          data: {
            sellerOrderId: 'so-1',
            sellerOrderCode: 'ORD-001-1',
            status,
          },
        }),
      ]);
    });

    it('should stay silent for their own changes and for unpaid orders', async () => {
      await change('CONFIRMED', 'SELLER');
      await change('CANCELLED', 'SELLER');
      await change('CANCELLED', 'CUSTOMER', null);
      expect(sellerMessages()).toEqual([]);
    });
  });

  it('should tell every admin when a paid order needs a refund', async () => {
    const order = { orderId: 'order-1', orderCode: 'ORD-001' };
    await listener.handlePaymentRefundRequired(order);
    expect(notifications.createForAdminsSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.ADMIN_REFUND_REQUIRED,
        title: 'Cần hoàn tiền cho đơn #ORD-001',
        data: order,
      }),
    );
  });

  it('should create ORDER_STATUS_CHANGED notification on seller-order.status-changed', async () => {
    await listener.handleSellerOrderStatusChanged({
      orderId: 'order-1',
      sellerOrderId: 'so-1',
      sellerOrderCode: 'ORD-001-1',
      customerId: 'cust-1',
      storeName: 'Shop An',
      status: 'CANCELLED',
      reason: 'Hết hàng',
      changedBy: 'SELLER',
      sellerUserId: 'seller-u1',
    });

    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'cust-1',
        type: NotificationType.ORDER_STATUS_CHANGED,
        body: expect.stringContaining('Hết hàng'),
      }),
    );
  });

  it('should create PAYMENT_SUCCEEDED, PAYMENT_FAILED, and expired notifications', async () => {
    await listener.handlePaymentSucceeded({
      paymentId: 'pay-1',
      orderId: 'order-1',
      orderCode: 'ORD-001',
      customerId: 'cust-1',
      amount: 330000,
    });
    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'cust-1',
        type: NotificationType.PAYMENT_SUCCEEDED,
      }),
    );

    await listener.handlePaymentFailed({
      paymentId: 'pay-2',
      orderId: 'order-2',
      orderCode: 'ORD-002',
      customerId: 'cust-1',
      reason: 'Ngân hàng từ chối',
    });
    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'cust-1',
        type: NotificationType.PAYMENT_FAILED,
        body: expect.stringContaining('Ngân hàng từ chối'),
      }),
    );
    expect(notifications.createForAdminsSafe).not.toHaveBeenCalled();

    // Tiền về sau khi đơn đã kết thúc: không được mời khách "thanh toán lại".
    await listener.handlePaymentFailed({
      paymentId: 'pay-2',
      orderId: 'order-2',
      orderCode: 'ORD-002',
      customerId: 'cust-1',
      reason: 'đơn đã kết thúc trước khi tiền về',
      refundPending: true,
    });
    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'cust-1',
        type: NotificationType.PAYMENT_FAILED,
        title: expect.stringContaining('hoàn lại'),
        body: expect.stringContaining('sẽ được hoàn lại'),
      }),
    );
    expect(notifications.createSafe).not.toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining('thử thanh toán lại'),
        data: expect.objectContaining({ refundPending: true }),
      }),
    );
    expect(notifications.createForAdminsSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.ADMIN_REFUND_REQUIRED,
        data: { orderId: 'order-2', orderCode: 'ORD-002' },
      }),
    );

    await listener.handlePaymentExpired({
      paymentId: 'pay-3',
      orderId: 'order-3',
      orderCode: 'ORD-003',
      customerId: 'cust-1',
    });
    expect(notifications.createSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'cust-1',
        type: NotificationType.PAYMENT_FAILED,
        data: expect.objectContaining({ expired: true }),
      }),
    );
  });

  it('should tell the customer how much was refunded and where the money goes', async () => {
    const payload = {
      paymentId: 'pay-4',
      orderId: 'order-4',
      orderCode: 'ORD-004',
      customerId: 'cust-1',
      amount: 130000,
    };

    await listener.handlePaymentRefunded({ ...payload, viaVnpay: true });
    expect(notifications.createSafe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        userId: 'cust-1',
        type: NotificationType.PAYMENT_REFUNDED,
        title: 'Đã hoàn 130.000đ cho đơn #ORD-004',
        body: expect.stringContaining('hoàn qua VNPay'),
        data: expect.objectContaining({ orderId: 'order-4', amount: 130000 }),
      }),
    );

    await listener.handlePaymentRefunded({ ...payload, viaVnpay: false });
    expect(notifications.createSafe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: expect.not.stringContaining('VNPay'),
      }),
    );
  });
});
