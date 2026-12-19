import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import {
  DomainEvent,
  NotificationType,
} from '../src/common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductStatus,
  SellerOrderStatus,
  UserStatus,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { configureApp } from '../src/setup-app';

describe('Notifications (T-21) & Admin (T-22) API (e2e)', () => {
  let app: NestExpressApplication;
  let jwt: JwtService;
  let events: EventEmitter2;

  const prismaMock = {
    checkConnection: jest.fn().mockResolvedValue(true),
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    notification: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    user: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    refreshToken: {
      updateMany: jest.fn(),
    },
    seller: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
    },
    product: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    review: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    order: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    sellerOrder: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      aggregate: jest.fn(),
    },
    inventory: {
      updateMany: jest.fn(),
    },
    // Các đơn trong spec này không dùng voucher: hủy đơn không có lượt nào để trả.
    voucherRedemption: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn(),
    },
    payment: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    // Nhật ký thao tác Admin (AdminAuditInterceptor) ghi sau mỗi thao tác thành công.
    adminAuditLog: {
      create: jest.fn(),
    },
  };

  const redisMock = {
    getJson: jest.fn().mockResolvedValue(null),
    setJson: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(RedisService)
      .useValue(redisMock)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    jwt = app.get(JwtService);
    events = app.get(EventEmitter2);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    redisMock.getJson.mockResolvedValue(null);
    prismaMock.$transaction.mockImplementation(
      (fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock),
    );
  });

  const signToken = (sub: string, roles: Role[]) =>
    jwt.signAsync({ sub, email: `${sub}@example.com`, roles });

  describe('T-21 Notifications API', () => {
    it('GET /api/notifications should require authentication', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/notifications')
        .expect(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('GET /api/notifications & /unread-count should validate query and return envelope', async () => {
      const token = await signToken('user-1', [Role.CUSTOMER]);

      const badRes = await request(app.getHttpServer())
        .get('/api/notifications?isRead=notabool')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

      prismaMock.notification.findMany.mockResolvedValue([
        {
          id: '11111111-1111-4111-8111-111111111111',
          type: NotificationType.SELLER_APPROVED,
          title: 'Duyệt thành công',
          body: 'Chúc mừng',
          data: { sellerId: 's-1' },
          isRead: false,
          createdAt: new Date(),
        },
      ]);
      prismaMock.notification.count.mockResolvedValue(1);

      const listRes = await request(app.getHttpServer())
        .get('/api/notifications?isRead=false&page=1&limit=10')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(listRes.body.success).toBe(true);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.meta.total).toBe(1);

      const unreadRes = await request(app.getHttpServer())
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(unreadRes.body.data).toEqual({ count: 1 });
    });

    it('PATCH /api/notifications/:id/read and /read-all should enforce UUID validation and ownership', async () => {
      const token = await signToken('user-1', [Role.CUSTOMER]);

      await request(app.getHttpServer())
        .patch('/api/notifications/not-a-uuid/read')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      prismaMock.notification.findFirst.mockResolvedValue(null);
      const notFoundRes = await request(app.getHttpServer())
        .patch('/api/notifications/11111111-1111-4111-8111-111111111111/read')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
      expect(notFoundRes.body.error.code).toBe('NOTIFICATION_NOT_FOUND');

      prismaMock.notification.updateMany.mockResolvedValue({ count: 3 });
      const allRes = await request(app.getHttpServer())
        .patch('/api/notifications/read-all')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(allRes.body.data).toEqual({ updated: 3 });
    });

    it('should persist notification when seller.approved domain event is emitted', async () => {
      prismaMock.notification.create.mockResolvedValue({});

      await events.emitAsync(DomainEvent.SELLER_APPROVED, {
        sellerId: 'seller-1',
        userId: 'user-1',
      });

      expect(prismaMock.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            type: NotificationType.SELLER_APPROVED,
          }),
        }),
      );
    });
  });

  describe('T-22 Admin API', () => {
    it('should block non-ADMIN users (CUSTOMER and SELLER) with 403 FORBIDDEN on all admin routes', async () => {
      const customerToken = await signToken('cust-1', [Role.CUSTOMER]);
      const sellerToken = await signToken('sell-1', [
        Role.CUSTOMER,
        Role.SELLER,
      ]);

      for (const path of [
        '/api/admin/users',
        '/api/admin/sellers',
        '/api/admin/products',
        '/api/admin/orders',
        '/api/admin/payments',
        '/api/admin/stats/overview',
      ]) {
        const r1 = await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${customerToken}`)
          .expect(403);
        expect(r1.body.error.code).toBe('FORBIDDEN');

        const r2 = await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${sellerToken}`)
          .expect(403);
        expect(r2.body.error.code).toBe('FORBIDDEN');
      }
    });

    it('PATCH /api/admin/users/:id/status should block self-ban and revoke sessions on ban', async () => {
      const adminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const targetId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const adminToken = await signToken(adminId, [Role.ADMIN]);

      const selfBanRes = await request(app.getHttpServer())
        .patch(`/api/admin/users/${adminId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: UserStatus.BANNED })
        .expect(400);
      expect(selfBanRes.body.error.code).toBe('CANNOT_BAN_SELF');

      prismaMock.user.findUnique.mockResolvedValue({ id: targetId });
      prismaMock.user.update.mockResolvedValue({
        id: targetId,
        email: 'target@example.com',
        fullName: 'Target',
        phone: null,
        avatarUrl: null,
        status: UserStatus.BANNED,
        createdAt: new Date(),
        userRoles: [{ role: { name: Role.CUSTOMER } }],
        seller: null,
      });
      prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 2 });

      const banRes = await request(app.getHttpServer())
        .patch(`/api/admin/users/${targetId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: UserStatus.BANNED })
        .expect(200);
      expect(banRes.body.data.status).toBe(UserStatus.BANNED);
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledTimes(1);
    });

    it('PATCH /api/admin/products/:id/status should only allow BANNED or HIDDEN', async () => {
      const adminToken = await signToken('admin-1', [Role.ADMIN]);
      const prodId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

      await request(app.getHttpServer())
        .patch(`/api/admin/products/${prodId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: ProductStatus.ACTIVE })
        .expect(400);

      prismaMock.product.findFirst.mockResolvedValue({ id: prodId });
      prismaMock.product.update.mockResolvedValue({
        id: prodId,
        status: ProductStatus.BANNED,
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/admin/products/${prodId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: ProductStatus.BANNED, reason: 'Hàng giả' })
        .expect(200);
      expect(res.body.data).toEqual({
        id: prodId,
        status: ProductStatus.BANNED,
      });
    });

    it('POST /api/admin/seller-orders/:id/cancel and PATCH /api/admin/payments/:id/refund should enforce validation and transitions', async () => {
      const adminToken = await signToken('admin-1', [Role.ADMIN]);
      const soId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const payId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

      // Missing reason -> 400
      await request(app.getHttpServer())
        .post(`/api/admin/seller-orders/${soId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(400);

      prismaMock.sellerOrder.findUnique.mockResolvedValue({
        id: soId,
        code: 'ORD-001-1',
        orderId: 'ord-1',
        status: SellerOrderStatus.PENDING,
        store: { name: 'Shop A' },
        items: [{ variantId: 'var-1', quantity: 1 }],
        order: {
          id: 'ord-1',
          customerId: 'cust-1',
          status: OrderStatus.PROCESSING,
          paymentMethod: PaymentMethod.COD,
          sellerOrders: [{ id: soId, status: SellerOrderStatus.PENDING }],
          payments: [
            {
              id: payId,
              status: PaymentStatus.PENDING,
              method: PaymentMethod.COD,
            },
          ],
        },
      });
      // Hủy có điều kiện (status vẫn PENDING) rồi đọc lại kiện hàng.
      prismaMock.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.sellerOrder.findUniqueOrThrow.mockResolvedValue({
        id: soId,
        code: 'ORD-001-1',
        status: SellerOrderStatus.CANCELLED,
        subtotal: 100000,
        shippingFee: 30000,
        total: 130000,
        cancelReason: 'Admin hủy',
        confirmedAt: null,
        shippedAt: null,
        deliveredAt: null,
        completedAt: null,
        cancelledAt: new Date(),
        store: { id: 'store-1', name: 'Shop A', slug: 'shop-a' },
        items: [],
      });
      prismaMock.inventory.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.order.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.notification.create.mockResolvedValue({});

      const cancelRes = await request(app.getHttpServer())
        .post(`/api/admin/seller-orders/${soId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Admin hủy' })
        .expect(200);
      expect(cancelRes.body.data.status).toBe(SellerOrderStatus.CANCELLED);

      // Refund invalid transition -> 409
      prismaMock.payment.findUnique.mockResolvedValue({
        id: payId,
        status: PaymentStatus.PAID,
        providerPayload: null,
      });
      const conflictRes = await request(app.getHttpServer())
        .patch(`/api/admin/payments/${payId}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ note: 'Test' })
        .expect(409);
      expect(conflictRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('GET /api/admin/stats/overview and /revenue should enforce max 90-day range', async () => {
      const adminToken = await signToken('admin-1', [Role.ADMIN]);

      prismaMock.user.count.mockResolvedValue(5);
      prismaMock.seller.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
      prismaMock.product.count.mockResolvedValue(34);
      prismaMock.order.count.mockResolvedValue(0);
      prismaMock.sellerOrder.aggregate.mockResolvedValue({
        _sum: { total: null },
      });

      const ovRes = await request(app.getHttpServer())
        .get('/api/admin/stats/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(ovRes.body.data).toEqual({
        userCount: 5,
        sellerCount: 2,
        pendingSellerCount: 1,
        productCount: 34,
        orderCount: 0,
        revenue: 0,
      });

      await request(app.getHttpServer())
        .get('/api/admin/stats/revenue?from=2026-01-01&to=2026-12-31')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });
  });
});
