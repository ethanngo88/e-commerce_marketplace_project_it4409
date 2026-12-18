import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { Role } from '../../common/auth/auth-user';
import { DomainEvent } from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
  UserStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { BannedUsersService } from '../auth/banned-users.service';
import { TokenService } from '../auth/token.service';
import {
  ADMIN_STATS_OVERVIEW_CACHE_KEY,
  ADMIN_STATS_OVERVIEW_TTL_SECONDS,
  AdminService,
  computeOrderStatus,
} from './admin.service';
import { AdminProductTargetStatus } from './dto/admin-action.dto';
import {
  AdminOrdersQueryDto,
  AdminPaymentsQueryDto,
  AdminProductsQueryDto,
  AdminReviewsQueryDto,
  AdminSellersQueryDto,
  AdminUsersQueryDto,
} from './dto/admin-query.dto';

describe('AdminService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tokens: jest.Mocked<Pick<TokenService, 'revokeAllForUser'>>;
  let redis: jest.Mocked<Pick<RedisService, 'getJson' | 'setJson'>>;
  let events: jest.Mocked<Pick<EventEmitter2, 'emit'>>;
  let bannedUsers: jest.Mocked<
    Pick<BannedUsersService, 'markBanned' | 'clear'>
  >;
  let service: AdminService;

  const sampleUserRecord = {
    id: 'user-2',
    email: 'customer@example.com',
    fullName: 'Nguyen Van A',
    phone: '0912345678',
    avatarUrl: null,
    status: UserStatus.ACTIVE,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    userRoles: [{ role: { name: Role.CUSTOMER } }],
    seller: null,
  };

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation((async (fn: unknown) => {
      if (typeof fn === 'function') {
        return (fn as (tx: PrismaService) => Promise<unknown>)(prisma);
      }
      return [];
    }) as never);
    // Đơn không có voucher: không có lượt nào để trả khi hủy.
    prisma.voucherRedemption.findMany.mockResolvedValue([]);
    tokens = {
      revokeAllForUser: jest.fn().mockResolvedValue(undefined),
    };
    redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    events = {
      emit: jest.fn(),
    };
    bannedUsers = {
      markBanned: jest.fn().mockResolvedValue(undefined),
      clear: jest.fn().mockResolvedValue(undefined),
    };
    service = new AdminService(
      prisma,
      tokens as unknown as TokenService,
      redis as unknown as RedisService,
      events as unknown as EventEmitter2,
      bannedUsers as unknown as BannedUsersService,
    );
  });

  describe('users management', () => {
    it('should list users with search, role, and status filters', async () => {
      prisma.user.findMany.mockResolvedValue([sampleUserRecord as never]);
      prisma.user.count.mockResolvedValue(1);

      const query = Object.assign(new AdminUsersQueryDto(), {
        q: 'customer',
        role: Role.CUSTOMER,
        status: UserStatus.ACTIVE,
        page: 1,
        limit: 20,
      });
      const res = await service.listUsers(query);

      expect(res.data).toHaveLength(1);
      expect(res.data[0].roles).toEqual([Role.CUSTOMER]);
      expect(res.meta.total).toBe(1);
    });

    it('should return user detail with orderCount and seller info', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...sampleUserRecord,
        _count: { orders: 3 },
        seller: {
          id: 'seller-1',
          businessName: 'Shop A',
          phone: '0900000001',
          status: SellerStatus.APPROVED,
          store: { name: 'Store A', slug: 'store-a' },
        },
      } as never);

      const detail = await service.getUserDetail('user-2');
      expect(detail.orderCount).toBe(3);
      expect(detail.seller?.storeSlug).toBe('store-a');
    });

    it('should throw 404 USER_NOT_FOUND when user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getUserDetail('missing')).rejects.toMatchObject({
        code: 'USER_NOT_FOUND',
        status: 404,
      });
    });

    it('should reject banning own admin account with 400 CANNOT_BAN_SELF', async () => {
      await expect(
        service.updateUserStatus('admin-1', 'admin-1', {
          status: UserStatus.BANNED,
        }),
      ).rejects.toMatchObject({
        code: 'CANNOT_BAN_SELF',
        status: 400,
      });
    });

    it('should ban user and revoke all refresh tokens in transaction', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-2' } as never);
      prisma.user.update.mockResolvedValue({
        ...sampleUserRecord,
        status: UserStatus.BANNED,
      } as never);

      const updated = await service.updateUserStatus('admin-1', 'user-2', {
        status: UserStatus.BANNED,
      });

      expect(updated.status).toBe(UserStatus.BANNED);
      expect(tokens.revokeAllForUser).toHaveBeenCalledWith('user-2', prisma);
      // Chặn luôn access token còn hạn (JwtAuthGuard đọc danh sách này).
      expect(bannedUsers.markBanned).toHaveBeenCalledWith('user-2');
    });

    it('should unban user without revoking tokens', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-2' } as never);
      prisma.user.update.mockResolvedValue(sampleUserRecord as never);

      const updated = await service.updateUserStatus('admin-1', 'user-2', {
        status: UserStatus.ACTIVE,
      });

      expect(updated.status).toBe(UserStatus.ACTIVE);
      expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
      expect(bannedUsers.clear).toHaveBeenCalledWith('user-2');
    });
  });

  describe('sellers management', () => {
    it('should list sellers and return seller detail', async () => {
      prisma.seller.findMany.mockResolvedValue([
        {
          id: 'seller-1',
          userId: 'user-2',
          businessName: 'Shop A',
          phone: '0911111111',
          taxCode: null,
          status: SellerStatus.PENDING,
          rejectionReason: null,
          approvedAt: null,
          createdAt: new Date(),
          store: {
            id: 'store-1',
            name: 'Store A',
            slug: 'store-a',
            logoUrl: null,
          },
          user: {
            id: 'user-2',
            email: 's@example.com',
            fullName: 'S',
            status: UserStatus.ACTIVE,
          },
        } as never,
      ]);
      prisma.seller.count.mockResolvedValue(1);

      const list = await service.listSellers(
        Object.assign(new AdminSellersQueryDto(), {
          status: SellerStatus.PENDING,
          q: 'Shop',
        }),
      );
      expect(list.data).toHaveLength(1);

      prisma.seller.findUnique.mockResolvedValue({
        id: 'seller-1',
        userId: 'user-2',
        businessName: 'Shop A',
        phone: '0911111111',
        taxCode: null,
        status: SellerStatus.PENDING,
        rejectionReason: null,
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        store: {
          id: 'store-1',
          name: 'Store A',
          slug: 'store-a',
          description: 'Desc',
          logoUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { products: 5 },
        },
        user: {
          id: 'user-2',
          email: 's@example.com',
          fullName: 'S',
          phone: '0911111111',
          status: UserStatus.ACTIVE,
          createdAt: new Date(),
        },
      } as never);

      const detail = await service.getSellerDetail('seller-1');
      expect(detail.store?.productCount).toBe(5);
    });

    it('should throw 404 SELLER_NOT_FOUND when seller missing', async () => {
      prisma.seller.findUnique.mockResolvedValue(null);
      await expect(service.getSellerDetail('missing')).rejects.toMatchObject({
        code: 'SELLER_NOT_FOUND',
        status: 404,
      });
    });
  });

  describe('products and reviews moderation', () => {
    it('should list products and update status to BANNED/HIDDEN', async () => {
      prisma.product.findMany.mockResolvedValue([
        {
          id: 'prod-1',
          name: 'Áo thun',
          slug: 'ao-thun',
          status: ProductStatus.ACTIVE,
          minPrice: 120000,
          ratingAvg: new Prisma.Decimal('4.50'),
          ratingCount: 10,
          soldCount: 25,
          createdAt: new Date(),
          store: { id: 'store-1', name: 'Store A', slug: 'store-a' },
          category: { id: 'cat-1', name: 'Áo', slug: 'ao' },
          images: [{ url: 'https://img/1.jpg' }],
        } as never,
      ]);
      prisma.product.count.mockResolvedValue(1);

      const res = await service.listProducts(
        Object.assign(new AdminProductsQueryDto(), {
          q: 'áo',
          status: ProductStatus.ACTIVE,
        }),
      );
      expect(res.data[0].ratingAvg).toBe(4.5);
      expect(res.data[0].thumbnail).toBe('https://img/1.jpg');

      prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' } as never);
      prisma.product.update.mockResolvedValue({
        id: 'prod-1',
        status: ProductStatus.BANNED,
      } as never);

      const banned = await service.updateProductStatus('prod-1', {
        status: AdminProductTargetStatus.BANNED,
        reason: 'Vi phạm',
      });
      expect(banned.status).toBe(ProductStatus.BANNED);
    });

    it('should hide review and recalculate product ratingAvg and ratingCount', async () => {
      prisma.review.findMany.mockResolvedValue([]);
      prisma.review.count.mockResolvedValue(0);
      await service.listReviews(
        Object.assign(new AdminReviewsQueryDto(), { isHidden: false }),
      );

      prisma.review.findUnique.mockResolvedValue({
        id: 'rev-1',
        productId: 'prod-1',
      } as never);
      prisma.review.update.mockResolvedValue({
        id: 'rev-1',
        rating: 1,
        comment: 'Spam',
        isHidden: true,
        createdAt: new Date(),
        product: { id: 'prod-1', name: 'Áo', slug: 'ao' },
        user: { id: 'u-1', email: 'u@e.com', fullName: 'U' },
      } as never);
      prisma.review.aggregate.mockResolvedValue({
        _count: { _all: 2 },
        _avg: { rating: 4.5 },
      } as never);
      prisma.product.update.mockResolvedValue({} as never);

      const updated = await service.updateReviewVisibility('rev-1', {
        isHidden: true,
      });
      expect(updated.isHidden).toBe(true);
      expect(prisma.product.update).toHaveBeenCalledWith({
        where: { id: 'prod-1' },
        data: { ratingCount: 2, ratingAvg: 4.5 },
      });
    });

    it('should throw 404 REVIEW_NOT_FOUND when review missing', async () => {
      prisma.review.findUnique.mockResolvedValue(null);
      await expect(
        service.updateReviewVisibility('missing', { isHidden: true }),
      ).rejects.toMatchObject({ code: 'REVIEW_NOT_FOUND', status: 404 });
    });
  });

  describe('orders and payments management', () => {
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
          },
        ],
      } as never);

      const detail = await service.getOrderDetail('ord-1');
      expect(detail.payments[0].orderCode).toBe('ORD-001');
      // Mới hủy một kiện: chỉ hoàn tiền kiện đó, không hoàn cả 330.000đ.
      expect(detail.payments[0].refundableAmount).toBe(130000);
    });

    it('should cancel PENDING seller order, restore stock in sorted order, mark PAID payment REFUND_PENDING and emit event', async () => {
      prisma.sellerOrder.findUnique.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-001-1',
        orderId: 'ord-1',
        status: SellerOrderStatus.PENDING,
        store: { name: 'Shop An' },
        items: [
          { variantId: 'var-b', quantity: 2 },
          { variantId: 'var-a', quantity: 1 },
        ],
        order: {
          id: 'ord-1',
          customerId: 'cust-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.VNPAY,
          sellerOrders: [{ id: 'so-1', status: SellerOrderStatus.PENDING }],
          payments: [
            {
              id: 'pay-1',
              status: PaymentStatus.PAID,
              method: PaymentMethod.VNPAY,
            },
          ],
        },
      } as never);
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      prisma.sellerOrder.findUniqueOrThrow.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-001-1',
        status: SellerOrderStatus.CANCELLED,
      } as never);
      prisma.inventory.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.cancelSellerOrder('so-1', {
        reason: 'Hết hàng',
      });

      expect(res.status).toBe(SellerOrderStatus.CANCELLED);
      // Khóa đơn trước khi đọc, và chỉ hủy khi kiện hàng vẫn ở trạng thái vừa đọc.
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.sellerOrder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'so-1', status: SellerOrderStatus.PENDING },
        }),
      );
      // Kiểm tra hoàn kho theo thứ tự variantId tăng dần (var-a trước var-b)
      expect(prisma.inventory.updateMany).toHaveBeenNthCalledWith(1, {
        where: { variantId: 'var-a' },
        data: { quantity: { increment: 1 } },
      });
      expect(prisma.inventory.updateMany).toHaveBeenNthCalledWith(2, {
        where: { variantId: 'var-b' },
        data: { quantity: { increment: 2 } },
      });
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'ord-1', status: OrderStatus.PROCESSING },
        data: { status: OrderStatus.CANCELLED },
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'pay-1', status: PaymentStatus.PAID },
        data: { status: PaymentStatus.REFUND_PENDING },
      });
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.SELLER_ORDER_STATUS_CHANGED,
        expect.objectContaining({
          sellerOrderId: 'so-1',
          status: SellerOrderStatus.CANCELLED,
        }),
      );
    });

    it('should reject cancelling SHIPPING seller order with 409 INVALID_STATUS_TRANSITION', async () => {
      prisma.sellerOrder.findUnique.mockResolvedValue({
        id: 'so-1',
        status: SellerOrderStatus.SHIPPING,
        store: { name: 'Shop An' },
        items: [],
        order: {
          id: 'ord-1',
          customerId: 'c-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.COD,
          sellerOrders: [],
          payments: [],
        },
      } as never);

      await expect(
        service.cancelSellerOrder('so-1', { reason: 'Test' }),
      ).rejects.toMatchObject({
        code: 'INVALID_STATUS_TRANSITION',
        status: 409,
      });
    });

    it('should complete DELIVERED seller order, increment soldCount, settle COD payment and emit event', async () => {
      prisma.sellerOrder.findUnique.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-002-1',
        orderId: 'ord-2',
        status: SellerOrderStatus.DELIVERED,
        store: { name: 'Shop An' },
        items: [{ productId: 'prod-1', quantity: 3 }],
        order: {
          id: 'ord-2',
          customerId: 'cust-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.COD,
          sellerOrders: [{ id: 'so-1', status: SellerOrderStatus.DELIVERED }],
          payments: [
            {
              id: 'pay-2',
              status: PaymentStatus.PENDING,
              method: PaymentMethod.COD,
            },
          ],
        },
      } as never);
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      prisma.sellerOrder.findUniqueOrThrow.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-002-1',
        status: SellerOrderStatus.COMPLETED,
      } as never);
      prisma.product.update.mockResolvedValue({} as never);
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.completeSellerOrder('so-1');

      expect(res.status).toBe(SellerOrderStatus.COMPLETED);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.product.update).toHaveBeenCalledWith({
        where: { id: 'prod-1' },
        data: { soldCount: { increment: 3 } },
      });
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'ord-2', status: OrderStatus.PROCESSING },
        data: { status: OrderStatus.COMPLETED },
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'pay-2', status: PaymentStatus.PENDING },
          data: expect.objectContaining({ status: PaymentStatus.PAID }),
        }),
      );
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.SELLER_ORDER_STATUS_CHANGED,
        expect.objectContaining({ status: SellerOrderStatus.COMPLETED }),
      );
    });

    it('should reject an admin cancel that lost the race to another status change (409)', async () => {
      prisma.sellerOrder.findUnique.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-001-1',
        orderId: 'ord-1',
        status: SellerOrderStatus.PENDING,
        store: { name: 'Shop An' },
        items: [{ variantId: 'var-a', quantity: 1 }],
        order: {
          id: 'ord-1',
          customerId: 'cust-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.COD,
          sellerOrders: [{ id: 'so-1', status: SellerOrderStatus.PENDING }],
          payments: [],
        },
      } as never);
      // Khách đã hủy kiện này ngay trước đó: điều kiện status = PENDING không còn khớp.
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.cancelSellerOrder('so-1', { reason: 'Hết hàng' }),
      ).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
      expect(prisma.inventory.updateMany).not.toHaveBeenCalled();
    });

    it('should settle a COD payment when cancelling the last undelivered seller order completes the order', async () => {
      prisma.sellerOrder.findUnique.mockResolvedValue({
        id: 'so-2',
        code: 'ORD-003-2',
        orderId: 'ord-3',
        status: SellerOrderStatus.PENDING,
        store: { name: 'Shop Binh' },
        items: [],
        order: {
          id: 'ord-3',
          customerId: 'cust-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.COD,
          sellerOrders: [
            { id: 'so-1', status: SellerOrderStatus.COMPLETED },
            { id: 'so-2', status: SellerOrderStatus.PENDING },
          ],
          payments: [
            {
              id: 'pay-3',
              status: PaymentStatus.PENDING,
              method: PaymentMethod.COD,
            },
          ],
        },
      } as never);
      prisma.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      prisma.sellerOrder.findUniqueOrThrow.mockResolvedValue({
        id: 'so-2',
        status: SellerOrderStatus.CANCELLED,
      } as never);
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      await service.cancelSellerOrder('so-2', { reason: 'Hết hàng' });

      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'ord-3', status: OrderStatus.PROCESSING },
        data: { status: OrderStatus.COMPLETED },
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'pay-3', status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.PAID, paidAt: expect.any(Date) },
      });
    });

    /** Giống phía seller: đơn online chưa trả tiền thì không hủy từng kiện. */
    it('should reject cancelling a seller order while the online order is unpaid', async () => {
      prisma.sellerOrder.findUnique.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-001-1',
        orderId: 'ord-1',
        status: SellerOrderStatus.PENDING,
        store: { name: 'Shop An' },
        items: [{ variantId: 'var-a', quantity: 1 }],
        order: {
          id: 'ord-1',
          customerId: 'cust-1',
          status: OrderStatus.PENDING_PAYMENT,
          paymentMethod: PaymentMethod.VNPAY,
          sellerOrders: [{ id: 'so-1', status: SellerOrderStatus.PENDING }],
          payments: [
            {
              id: 'pay-1',
              status: PaymentStatus.PENDING,
              method: PaymentMethod.VNPAY,
            },
          ],
        },
      } as never);

      await expect(
        service.cancelSellerOrder('so-1', { reason: 'Hết hàng' }),
      ).rejects.toMatchObject({
        code: 'ORDER_NOT_PAID',
        status: 409,
      });
      expect(prisma.sellerOrder.updateMany).not.toHaveBeenCalled();
      expect(prisma.inventory.updateMany).not.toHaveBeenCalled();
    });

    it('should list payments and confirm refund from REFUND_PENDING to REFUNDED', async () => {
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
          order: {
            code: 'ORD-001',
            sellerOrders: [
              { status: SellerOrderStatus.CANCELLED, total: 330000 },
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
      expect(list.data[0].orderCode).toBe('ORD-001');
      // Cả đơn bị hủy: hoàn đúng toàn bộ số tiền đã trả.
      expect(list.data[0].refundableAmount).toBe(330000);

      prisma.payment.findUnique.mockResolvedValue({
        id: 'pay-1',
        status: PaymentStatus.REFUND_PENDING,
        providerPayload: { bank: 'NCB' },
      } as never);
      prisma.payment.update.mockResolvedValue({
        id: 'pay-1',
        orderId: 'ord-1',
        method: PaymentMethod.VNPAY,
        amount: 330000,
        status: PaymentStatus.REFUNDED,
        providerTxnId: 'TXN-1',
        expiresAt: null,
        paidAt: new Date(),
        createdAt: new Date(),
        order: {
          code: 'ORD-001',
          sellerOrders: [
            { status: SellerOrderStatus.CANCELLED, total: 330000 },
          ],
        },
      } as never);

      const refunded = await service.refundPayment('pay-1', {
        note: 'Đã hoàn qua VCB',
      });
      expect(refunded.status).toBe(PaymentStatus.REFUNDED);
    });

    it('should reject refund when payment is not REFUND_PENDING', async () => {
      prisma.payment.findUnique.mockResolvedValue({
        id: 'pay-1',
        status: PaymentStatus.PAID,
        providerPayload: null,
      } as never);

      await expect(service.refundPayment('pay-1', {})).rejects.toMatchObject({
        code: 'INVALID_STATUS_TRANSITION',
        status: 409,
      });
    });
  });

  describe('stats and Redis cache', () => {
    it('should return cached overview stats on Redis hit without querying DB', async () => {
      const cached = {
        userCount: 10,
        sellerCount: 2,
        pendingSellerCount: 1,
        productCount: 36,
        orderCount: 5,
        revenue: 1500000,
      };
      redis.getJson.mockResolvedValueOnce(cached);

      const result = await service.getOverviewStats();
      expect(result).toEqual(cached);
      expect(prisma.user.count).not.toHaveBeenCalled();
    });

    it('should query DB and populate Redis cache (TTL 300s) on cache miss', async () => {
      prisma.user.count.mockResolvedValue(12);
      prisma.seller.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
      prisma.product.count.mockResolvedValue(40);
      prisma.order.count.mockResolvedValue(7);
      prisma.sellerOrder.aggregate.mockResolvedValue({
        _sum: { total: 2500000 },
      } as never);

      const result = await service.getOverviewStats();

      expect(result).toEqual({
        userCount: 12,
        sellerCount: 3,
        pendingSellerCount: 2,
        productCount: 40,
        orderCount: 7,
        revenue: 2500000,
      });
      expect(redis.setJson).toHaveBeenCalledWith(
        ADMIN_STATS_OVERVIEW_CACHE_KEY,
        result,
        ADMIN_STATS_OVERVIEW_TTL_SECONDS,
      );
    });

    it('should map daily revenue and top stores from raw SQL', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        { date: '2026-11-28', revenue: BigInt(500000), order_count: BigInt(2) },
      ]);
      const revenue = await service.getDailyRevenue({
        from: '2026-11-01',
        to: '2026-11-30',
      });
      expect(revenue).toEqual([
        { date: '2026-11-28', revenue: 500000, orderCount: 2 },
      ]);

      prisma.$queryRaw.mockResolvedValueOnce([
        {
          store_id: 'store-1',
          name: 'Shop An',
          revenue: BigInt(900000),
          order_count: BigInt(4),
        },
      ]);
      const topStores = await service.getTopStores({ limit: 5 });
      expect(topStores).toEqual([
        { storeId: 'store-1', name: 'Shop An', revenue: 900000, orderCount: 4 },
      ]);
    });
  });

  describe('computeOrderStatus helper', () => {
    it('should compute CANCELLED when all seller orders cancelled and COMPLETED when terminal with >=1 completed', () => {
      expect(
        computeOrderStatus(OrderStatus.PROCESSING, [
          SellerOrderStatus.CANCELLED,
          SellerOrderStatus.CANCELLED,
        ]),
      ).toBe(OrderStatus.CANCELLED);

      expect(
        computeOrderStatus(OrderStatus.PROCESSING, [
          SellerOrderStatus.COMPLETED,
          SellerOrderStatus.CANCELLED,
        ]),
      ).toBe(OrderStatus.COMPLETED);

      expect(
        computeOrderStatus(OrderStatus.PROCESSING, [
          SellerOrderStatus.COMPLETED,
          SellerOrderStatus.SHIPPING,
        ]),
      ).toBe(OrderStatus.PROCESSING);
    });
  });
});
