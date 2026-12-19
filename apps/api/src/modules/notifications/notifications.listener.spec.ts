import { NotificationType } from '../../common/events/domain-events';
import { FollowsService } from '../follows/follows.service';
import { NotificationsListener } from './notifications.listener';
import { NotificationsService } from './notifications.service';

describe('NotificationsListener', () => {
  let notifications: jest.Mocked<
    Pick<NotificationsService, 'createSafe' | 'createManySafe'>
  >;
  let follows: { followerIdBatches: jest.Mock };
  let listener: NotificationsListener;

  beforeEach(() => {
    notifications = {
      createSafe: jest.fn().mockResolvedValue(undefined),
      createManySafe: jest.fn().mockResolvedValue(undefined),
    };
    follows = { followerIdBatches: jest.fn() };
    listener = new NotificationsListener(
      notifications as unknown as NotificationsService,
      follows as unknown as FollowsService,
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

  it('should create ORDER_NEW notifications for every seller on order.created', async () => {
    await listener.handleOrderCreated({
      orderId: 'order-1',
      orderCode: 'ORD-20261129-001',
      customerId: 'cust-1',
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

  it('should create ORDER_STATUS_CHANGED notification on seller-order.status-changed', async () => {
    await listener.handleSellerOrderStatusChanged({
      orderId: 'order-1',
      sellerOrderId: 'so-1',
      sellerOrderCode: 'ORD-001-1',
      customerId: 'cust-1',
      storeName: 'Shop An',
      status: 'CANCELLED',
      reason: 'Hết hàng',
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
