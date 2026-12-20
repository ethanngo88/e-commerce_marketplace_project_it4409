import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import { NotificationType } from '../src/common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SellerOrderStatus,
} from '../src/generated/prisma/client';
import { PaymentsService } from '../src/modules/payments/payments.service';
import {
  DEV_VNPAY_HASH_SECRET,
  DEV_VNPAY_TMN_CODE,
  signVnpayParams,
} from '../src/modules/payments/vnpay.provider';
import { PrismaService } from '../src/prisma/prisma.service';
import { configureApp } from '../src/setup-app';
import {
  cleanCommerceDatabase,
  createTestAddress,
  createTestCategory,
  createTestProduct,
  createTestSellerWithStore,
  createTestUser,
  ensureRoles,
  signAccessToken,
} from './helpers/test-db';

describe('Commerce API (T-16 .. T-20) Real-DB Integration (e2e)', () => {
  jest.setTimeout(30_000);

  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let paymentsService: PaymentsService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    paymentsService = app.get(PaymentsService);

    await ensureRoles(prisma);
  });

  afterAll(async () => {
    if (prisma) {
      await cleanCommerceDatabase(prisma);
    }
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await cleanCommerceDatabase(prisma);
    await ensureRoles(prisma);
  });

  async function seedBaseScenario() {
    const category = await createTestCategory(prisma, {
      name: 'Thời trang',
      slug: 'thoi-trang',
    });
    const seller1 = await createTestSellerWithStore(prisma, {
      email: 'seller1@test.local',
      storeName: 'Shop An',
      storeSlug: 'shop-an',
    });
    const seller2 = await createTestSellerWithStore(prisma, {
      email: 'seller2@test.local',
      storeName: 'Shop Bình',
      storeSlug: 'shop-binh',
    });
    const product1 = await createTestProduct(prisma, {
      storeId: seller1.store.id,
      categoryId: category.id,
      name: 'Áo thun cotton',
      slug: 'ao-thun-cotton',
      price: 150000,
      stock: 10,
      sku: 'AT-01',
      variantName: 'Đỏ / L',
      lowStockThreshold: 5,
    });
    const product2 = await createTestProduct(prisma, {
      storeId: seller2.store.id,
      categoryId: category.id,
      name: 'Quần jean nam',
      slug: 'quan-jean-nam',
      price: 250000,
      stock: 8,
      sku: 'QJ-01',
      variantName: 'Xanh / 32',
      lowStockThreshold: 10,
    });
    const customer = await createTestUser(prisma, {
      email: 'customer@test.local',
      fullName: 'Trần Thị Khách',
      roles: [Role.CUSTOMER],
    });
    const address = await createTestAddress(prisma, customer.id);

    const customerToken = await signAccessToken(jwt, customer, [Role.CUSTOMER]);
    const seller1Token = await signAccessToken(jwt, seller1.user, [
      Role.CUSTOMER,
      Role.SELLER,
    ]);
    const seller2Token = await signAccessToken(jwt, seller2.user, [
      Role.CUSTOMER,
      Role.SELLER,
    ]);

    return {
      category,
      seller1,
      seller2,
      product1,
      product2,
      variant1: product1.variants[0],
      variant2: product2.variants[0],
      customer,
      address,
      customerToken,
      seller1Token,
      seller2Token,
    };
  }

  describe('T-16 Inventory API', () => {
    it('should list and update own store inventory and reject cross-store IDOR with 404', async () => {
      const ctx = await seedBaseScenario();

      const listRes = await request(app.getHttpServer())
        .get('/api/seller/inventory?q=AT-01')
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(200);

      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0]).toMatchObject({
        variantId: ctx.variant1.id,
        sku: 'AT-01',
        quantity: 10,
        lowStockThreshold: 5,
      });

      const patchRes = await request(app.getHttpServer())
        .patch(`/api/seller/inventory/${ctx.variant1.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ quantity: 3, lowStockThreshold: 4 })
        .expect(200);

      expect(patchRes.body.data).toMatchObject({
        variantId: ctx.variant1.id,
        quantity: 3,
        lowStockThreshold: 4,
      });

      const lowStockRes = await request(app.getHttpServer())
        .get('/api/seller/inventory?lowStock=true')
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(200);
      expect(lowStockRes.body.data).toHaveLength(1);

      const idorRes = await request(app.getHttpServer())
        .patch(`/api/seller/inventory/${ctx.variant2.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ quantity: 99 })
        .expect(404);
      expect(idorRes.body.error.code).toBe('VARIANT_NOT_FOUND');
    });
  });

  describe('T-17 Shopping Cart API', () => {
    it('should manage cart lazily, accumulate items, block own product & excess stock', async () => {
      const ctx = await seedBaseScenario();

      const emptyRes = await request(app.getHttpServer())
        .get('/api/cart')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(200);
      expect(emptyRes.body.data).toEqual({
        itemCount: 0,
        subtotal: 0,
        groups: [],
      });

      const ownRes = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ variantId: ctx.variant1.id, quantity: 1 })
        .expect(400);
      expect(ownRes.body.error.code).toBe('CANNOT_BUY_OWN_PRODUCT');

      await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 2 })
        .expect(201);

      const addMoreRes = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 3 })
        .expect(201);

      expect(addMoreRes.body.data.itemCount).toBe(5);
      expect(addMoreRes.body.data.subtotal).toBe(750000);
      const cartItemId = addMoreRes.body.data.groups[0].items[0].id;

      const overStockRes = await request(app.getHttpServer())
        .patch(`/api/cart/items/${cartItemId}`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ quantity: 11 })
        .expect(409);
      expect(overStockRes.body.error.code).toBe('INSUFFICIENT_STOCK');

      await request(app.getHttpServer())
        .patch(`/api/cart/items/${cartItemId}`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ quantity: 2 })
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/api/cart/items/${cartItemId}`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .delete('/api/cart')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(204);
    });
  });

  describe('IT-06 & IT-07: Multi-store COD Checkout & Atomic Rollback', () => {
    it('IT-06: should create 1 Order and 2 SellerOrders on COD checkout, decrease stock, clear cart, and notify sellers', async () => {
      const ctx = await seedBaseScenario();

      const c1 = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 2 })
        .expect(201);

      const c2 = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant2.id, quantity: 1 })
        .expect(201);

      const cartItemIds = c2.body.data.groups.flatMap(
        (g: { items: Array<{ id: string }> }) => g.items.map((i) => i.id),
      );
      expect(c1.body.data.itemCount).toBe(2);
      expect(cartItemIds).toHaveLength(2);

      const previewRes = await request(app.getHttpServer())
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ cartItemIds })
        .expect(200);
      expect(previewRes.body.data).toMatchObject({
        subtotal: 550000,
        shippingFee: 60000,
        total: 610000,
      });

      const orderRes = await request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          cartItemIds,
          addressId: ctx.address.id,
          paymentMethod: PaymentMethod.COD,
          note: 'Giao giờ hành chính',
        })
        .expect(201);

      expect(orderRes.body.data.paymentUrl).toBeNull();
      expect(orderRes.body.data.order.status).toBe(OrderStatus.PROCESSING);
      expect(orderRes.body.data.order.sellerOrders).toHaveLength(2);
      expect(orderRes.body.data.order.total).toBe(610000);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      const inv2 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant2.id },
      });
      expect(inv1.quantity).toBe(8);
      expect(inv2.quantity).toBe(7);

      const cartAfter = await request(app.getHttpServer())
        .get('/api/cart')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(200);
      expect(cartAfter.body.data.itemCount).toBe(0);

      // Đợi event listener ghi notifications
      await new Promise((r) => setTimeout(r, 150));
      const sellerNotifs = await prisma.notification.findMany({
        where: { type: NotificationType.ORDER_NEW },
      });
      expect(sellerNotifs).toHaveLength(2);
    });

    it('IT-07: should roll back entire transaction when one item lacks stock', async () => {
      const ctx = await seedBaseScenario();

      const c1 = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 2 })
        .expect(201);
      const c2 = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant2.id, quantity: 5 })
        .expect(201);

      // Giảm tồn kho variant2 xuống 1 sau khi đã thêm vào giỏ
      await prisma.inventory.update({
        where: { variantId: ctx.variant2.id },
        data: { quantity: 1 },
      });

      const cartItemIds = c2.body.data.groups.flatMap(
        (g: { items: Array<{ id: string }> }) => g.items.map((i) => i.id),
      );
      expect(c1.body.data.itemCount).toBe(2);

      const res = await request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          cartItemIds,
          addressId: ctx.address.id,
          paymentMethod: PaymentMethod.COD,
        })
        .expect(409);

      expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');

      const orderCount = await prisma.order.count();
      expect(orderCount).toBe(0);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inv1.quantity).toBe(10);
    });
  });

  describe('IT-08: Concurrency Checkout Protection', () => {
    it('IT-08: stock=1 with 5 parallel checkouts -> exactly 1 succeeds (201), 4 fail (409 INSUFFICIENT_STOCK), final stock=0', async () => {
      const category = await createTestCategory(prisma, {
        name: 'Flash Sale',
        slug: 'flash-sale',
      });
      const seller = await createTestSellerWithStore(prisma, {
        email: 'flash-seller@test.local',
        storeName: 'Flash Shop',
        storeSlug: 'flash-shop',
      });
      const product = await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: 'Tai nghe giới hạn',
        slug: 'tai-nghe-gioi-han',
        price: 500000,
        stock: 1,
      });
      const variantId = product.variants[0].id;

      const buyers: Array<{
        token: string;
        addressId: string;
        cartItemId: string;
      }> = [];
      for (let i = 0; i < 5; i++) {
        const user = await createTestUser(prisma, {
          email: `buyer-${i}@test.local`,
          roles: [Role.CUSTOMER],
        });
        const address = await createTestAddress(prisma, user.id);
        const token = await signAccessToken(jwt, user, [Role.CUSTOMER]);
        const cartRes = await request(app.getHttpServer())
          .post('/api/cart/items')
          .set('Authorization', `Bearer ${token}`)
          .send({ variantId, quantity: 1 })
          .expect(201);
        const cartItemId = cartRes.body.data.groups[0].items[0].id;
        buyers.push({ token, addressId: address.id, cartItemId });
      }

      const responses = await Promise.all(
        buyers.map((b) =>
          request(app.getHttpServer())
            .post('/api/orders')
            .set('Authorization', `Bearer ${b.token}`)
            .send({
              cartItemIds: [b.cartItemId],
              addressId: b.addressId,
              paymentMethod: PaymentMethod.COD,
            }),
        ),
      );

      const successes = responses.filter((r) => r.status === 201);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(successes).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      for (const c of conflicts) {
        expect(c.body.error.code).toBe('INSUFFICIENT_STOCK');
      }

      const finalInventory = await prisma.inventory.findUniqueOrThrow({
        where: { variantId },
      });
      expect(finalInventory.quantity).toBe(0);
      expect(await prisma.order.count()).toBe(1);
    });
  });

  describe('IT-09, IT-10, IT-11, IT-12: VNPay Flow, IPN Idempotency & Expiration', () => {
    function makeSignedVnpayQuery(
      paymentId: string,
      amountVnd: number,
      responseCode = '00',
      transactionNo = '14123456',
    ): Record<string, string> {
      const base: Record<string, string> = {
        vnp_TmnCode: DEV_VNPAY_TMN_CODE,
        vnp_Amount: String(amountVnd * 100),
        vnp_TxnRef: paymentId,
        vnp_ResponseCode: responseCode,
        vnp_TransactionStatus: responseCode === '00' ? '00' : '02',
        vnp_TransactionNo: transactionNo,
      };
      return {
        ...base,
        vnp_SecureHash: signVnpayParams(base, DEV_VNPAY_HASH_SECRET),
      };
    }

    it('IT-09, IT-10 & IT-12: should block unpaid seller confirmation, reject tampered IPN, and handle valid IPN idempotently', async () => {
      const ctx = await seedBaseScenario();
      const cartRes = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 1 })
        .expect(201);
      const cartItemId = cartRes.body.data.groups[0].items[0].id;

      const orderRes = await request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          cartItemIds: [cartItemId],
          addressId: ctx.address.id,
          paymentMethod: PaymentMethod.VNPAY,
        })
        .expect(201);

      const order = orderRes.body.data.order;
      const paymentId = order.payment.id;
      const sellerOrderId = order.sellerOrders[0].id;
      expect(order.status).toBe(OrderStatus.PENDING_PAYMENT);
      expect(orderRes.body.data.paymentUrl).toContain('vnp_SecureHash=');

      // IT-12: Seller cannot confirm unpaid VNPay order
      const unpaidRes = await request(app.getHttpServer())
        .patch(`/api/seller/orders/${sellerOrderId}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'CONFIRMED' })
        .expect(409);
      expect(unpaidRes.body.error.code).toBe('ORDER_NOT_PAID');

      // Seller cũng không được hủy kiện hàng khi khách còn đang thanh toán:
      // hủy sẽ hoàn kho trong lúc tiền có thể về bất cứ lúc nào.
      const unpaidCancelRes = await request(app.getHttpServer())
        .patch(`/api/seller/orders/${sellerOrderId}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'CANCELLED', reason: 'Hết hàng' })
        .expect(409);
      expect(unpaidCancelRes.body.error.code).toBe('ORDER_NOT_PAID');

      // IT-10: Bad signature & wrong amount
      const badSigRes = await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query({
          ...makeSignedVnpayQuery(paymentId, order.total),
          vnp_SecureHash: 'tampered',
        })
        .expect(200);
      expect(badSigRes.body).toEqual({
        RspCode: '97',
        Message: 'Invalid Checksum',
      });

      const badAmountRes = await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query(makeSignedVnpayQuery(paymentId, order.total + 1000))
        .expect(200);
      expect(badAmountRes.body).toEqual({
        RspCode: '04',
        Message: 'Invalid amount',
      });

      // Return URL read-only verification
      const returnRes = await request(app.getHttpServer())
        .get('/api/payments/vnpay/return')
        .query(makeSignedVnpayQuery(paymentId, order.total))
        .expect(200);
      expect(returnRes.body.data).toEqual({
        orderId: order.id,
        orderCode: order.code,
        success: true,
        message: null,
      });

      // IT-09: Valid IPN transitions Payment -> PAID & Order -> PROCESSING
      const ipn1 = await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query(makeSignedVnpayQuery(paymentId, order.total))
        .expect(200);
      expect(ipn1.body).toEqual({
        RspCode: '00',
        Message: 'Confirm Success',
      });

      const updatedOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      const updatedPayment = await prisma.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      expect(updatedOrder.status).toBe(OrderStatus.PROCESSING);
      expect(updatedPayment.status).toBe(PaymentStatus.PAID);

      // Idempotent second IPN call: giao dịch đã ghi nhận thành công nên trả
      // thành công, VNPay không cần gửi lại nữa (doc 03 mục 6.10).
      const ipn2 = await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query(makeSignedVnpayQuery(paymentId, order.total))
        .expect(200);
      expect(ipn2.body).toEqual({
        RspCode: '00',
        Message: 'Confirm Success',
      });

      const paymentsAfterIpn = await prisma.payment.findMany({
        where: { orderId: order.id },
      });
      expect(paymentsAfterIpn).toHaveLength(1);
      expect(paymentsAfterIpn[0].status).toBe(PaymentStatus.PAID);
    });

    it('should tell the seller about an online order after payment, and the admins about the refund', async () => {
      const ctx = await seedBaseScenario();
      const [admin, bannedAdmin] = await Promise.all(
        ['admin1@test.local', 'admin2@test.local'].map((email) =>
          createTestUser(prisma, { email, roles: [Role.ADMIN] }),
        ),
      );
      await prisma.user.update({
        where: { id: bannedAdmin.id },
        data: { status: 'BANNED' },
      });
      const http = () => request(app.getHttpServer());
      const customerAuth = { Authorization: `Bearer ${ctx.customerToken}` };
      const placeOrder = async () => {
        const cart = await http()
          .post('/api/cart/items')
          .set(customerAuth)
          .send({ variantId: ctx.variant1.id, quantity: 1 })
          .expect(201);
        const res = await http()
          .post('/api/orders')
          .set(customerAuth)
          .send({
            cartItemIds: [cart.body.data.groups[0].items[0].id],
            addressId: ctx.address.id,
            paymentMethod: PaymentMethod.VNPAY,
          })
          .expect(201);
        return res.body.data.order;
      };
      const cancel = (orderId: string) =>
        http()
          .post(`/api/orders/${orderId}/cancel`)
          .set(customerAuth)
          .send({ reason: 'Đổi ý' })
          .expect(200);
      const received = async (userId: string) => {
        await new Promise((r) => setTimeout(r, 200));
        const rows = await prisma.notification.findMany({
          where: { userId },
          orderBy: { createdAt: 'asc' },
          select: { type: true, data: true },
        });
        return rows;
      };
      const sellerId = ctx.seller1.user.id;

      // Đơn chưa trả tiền rồi bị hủy: người bán không liên quan.
      await cancel((await placeOrder()).id);
      expect(await received(sellerId)).toEqual([]);

      const order = await placeOrder();
      expect(await received(sellerId)).toEqual([]);

      // VNPay gửi IPN hai lần thì người bán vẫn chỉ nhận một thông báo.
      for (let i = 0; i < 2; i++) {
        await http()
          .get('/api/payments/vnpay/ipn')
          .query(makeSignedVnpayQuery(order.payment.id, order.total))
          .expect(200);
      }
      const sellerOrderId = order.sellerOrders[0].id;
      const newOrder = {
        type: NotificationType.ORDER_NEW,
        data: expect.objectContaining({ orderId: order.id, sellerOrderId }),
      };
      expect(await received(sellerId)).toEqual([newOrder]);
      expect(await received(admin.id)).toEqual([]);

      await cancel(order.id);
      expect(await received(sellerId)).toEqual([
        newOrder,
        {
          type: NotificationType.SELLER_ORDER_UPDATED,
          data: expect.objectContaining({ sellerOrderId, status: 'CANCELLED' }),
        },
      ]);
      expect(await received(admin.id)).toEqual([
        {
          type: NotificationType.ADMIN_REFUND_REQUIRED,
          data: { orderId: order.id, orderCode: order.code },
        },
      ]);
      expect(await received(bannedAdmin.id)).toEqual([]);

      // Thông báo mở trang thanh toán đã lọc theo mã đơn.
      const adminToken = await signAccessToken(jwt, admin, [Role.ADMIN]);
      const payments = await http()
        .get('/api/admin/payments')
        .query({ q: order.code.toLowerCase() })
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(payments.body.data).toEqual([
        expect.objectContaining({
          orderCode: order.code,
          status: PaymentStatus.REFUND_PENDING,
        }),
      ]);
    });

    it('IT-11: should allow retry before expiry, expire overdue payments, cancel order and restore stock', async () => {
      const ctx = await seedBaseScenario();
      const cartRes = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 3 })
        .expect(201);
      const cartItemId = cartRes.body.data.groups[0].items[0].id;

      const orderRes = await request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          cartItemIds: [cartItemId],
          addressId: ctx.address.id,
          paymentMethod: PaymentMethod.VNPAY,
        })
        .expect(201);
      const order = orderRes.body.data.order;

      const retryRes = await request(app.getHttpServer())
        .post(`/api/payments/order/${order.id}/retry`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(201);
      expect(retryRes.body.data.payment.status).toBe(PaymentStatus.PENDING);
      expect(retryRes.body.data.paymentUrl).toContain('vnp_SecureHash=');

      // Force expiration in DB
      await prisma.payment.updateMany({
        where: { orderId: order.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const expiredRetry = await request(app.getHttpServer())
        .post(`/api/payments/order/${order.id}/retry`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(409);
      expect(expiredRetry.body.error.code).toBe('PAYMENT_EXPIRED');

      const expiredCount = await paymentsService.expirePendingPayments(
        new Date(),
      );
      expect(expiredCount).toBe(1);

      const finalOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { sellerOrders: true },
      });
      expect(finalOrder.status).toBe(OrderStatus.CANCELLED);
      expect(finalOrder.sellerOrders[0].status).toBe(
        SellerOrderStatus.CANCELLED,
      );
      expect(finalOrder.sellerOrders[0].cancelReason).toBe(
        'Hết hạn thanh toán',
      );

      const inv = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inv.quantity).toBe(10);
    });
  });

  describe('IT-13, IT-14, IT-15, IT-16, IT-17: Lifecycle, Cancel, Isolation & Reviews', () => {
    it('IT-13, IT-15, IT-16, IT-17: full lifecycle, seller/customer IDOR, and reviews with rating recalculation', async () => {
      const ctx = await seedBaseScenario();
      const otherCustomer = await createTestUser(prisma, {
        email: 'other-customer@test.local',
        roles: [Role.CUSTOMER],
      });
      const otherToken = await signAccessToken(jwt, otherCustomer, [
        Role.CUSTOMER,
      ]);

      const cartRes = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 2 })
        .expect(201);
      const cartItemId = cartRes.body.data.groups[0].items[0].id;

      const orderRes = await request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          cartItemIds: [cartItemId],
          addressId: ctx.address.id,
          paymentMethod: PaymentMethod.COD,
        })
        .expect(201);
      const order = orderRes.body.data.order;
      const sellerOrderId = order.sellerOrders[0].id;
      const orderItemId = order.sellerOrders[0].items[0].id;

      // IT-15: Seller 2 cannot see Seller 1's sellerOrder
      await request(app.getHttpServer())
        .get(`/api/seller/orders/${sellerOrderId}`)
        .set('Authorization', `Bearer ${ctx.seller2Token}`)
        .expect(404);

      // IT-16: Other customer cannot view order or payment
      await request(app.getHttpServer())
        .get(`/api/orders/${order.id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/payments/order/${order.id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);

      // IT-17: Cannot review before DELIVERED
      const earlyReview = await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ orderItemId, rating: 5, comment: 'Chưa nhận' })
        .expect(403);
      expect(earlyReview.body.error.code).toBe('REVIEW_NOT_ALLOWED');

      // IT-13: PENDING -> CONFIRMED -> SHIPPING -> DELIVERED -> COMPLETED
      await request(app.getHttpServer())
        .patch(`/api/seller/orders/${sellerOrderId}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'CONFIRMED' })
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/api/seller/orders/${sellerOrderId}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'SHIPPING' })
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/api/seller/orders/${sellerOrderId}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'DELIVERED' })
        .expect(200);

      const confirmRes = await request(app.getHttpServer())
        .post(
          `/api/orders/${order.id}/seller-orders/${sellerOrderId}/confirm-received`,
        )
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(200);

      expect(confirmRes.body.data.status).toBe(OrderStatus.COMPLETED);
      expect(confirmRes.body.data.payment.status).toBe(PaymentStatus.PAID);

      const updatedProduct = await prisma.product.findUniqueOrThrow({
        where: { id: ctx.product1.id },
      });
      expect(updatedProduct.soldCount).toBe(2);

      // IT-17: Create review -> update -> duplicate blocked -> public listing masked
      const reviewRes = await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ orderItemId, rating: 5, comment: 'Rất đẹp' })
        .expect(201);
      const reviewId = reviewRes.body.data.id;

      const dupReview = await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ orderItemId, rating: 4 })
        .expect(409);
      expect(dupReview.body.error.code).toBe('REVIEW_ALREADY_EXISTS');

      await request(app.getHttpServer())
        .patch(`/api/reviews/${reviewId}`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ rating: 4, comment: 'Khá tốt' })
        .expect(200);

      const ratedProduct = await prisma.product.findUniqueOrThrow({
        where: { id: ctx.product1.id },
      });
      expect(ratedProduct.ratingCount).toBe(1);
      expect(Number(ratedProduct.ratingAvg)).toBe(4);

      const publicReviews = await request(app.getHttpServer())
        .get(`/api/products/${ctx.product1.id}/reviews`)
        .expect(200);
      expect(publicReviews.body.data[0].user.fullName).not.toBe(
        'Trần Thị Khách',
      );
      expect(publicReviews.body.meta.summary).toEqual({
        ratingAvg: 4,
        ratingCount: 1,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 },
      });
    });

    it('IT-14: partial cancel on PROCESSING order restores stock for cancelled store only', async () => {
      const ctx = await seedBaseScenario();

      await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant1.id, quantity: 2 })
        .expect(201);
      const c2 = await request(app.getHttpServer())
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ variantId: ctx.variant2.id, quantity: 3 })
        .expect(201);

      const cartItemIds = c2.body.data.groups.flatMap(
        (g: { items: Array<{ id: string }> }) => g.items.map((i) => i.id),
      );

      const orderRes = await request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          cartItemIds,
          addressId: ctx.address.id,
          paymentMethod: PaymentMethod.COD,
        })
        .expect(201);

      const order = orderRes.body.data.order;
      const so1 = order.sellerOrders.find(
        (s: { store: { id: string } }) => s.store.id === ctx.seller1.store.id,
      );
      const so2 = order.sellerOrders.find(
        (s: { store: { id: string } }) => s.store.id === ctx.seller2.store.id,
      );

      const cancelRes = await request(app.getHttpServer())
        .post(`/api/orders/${order.id}/seller-orders/${so1.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ reason: 'Đặt nhầm size' })
        .expect(200);

      expect(cancelRes.body.data.status).toBe(OrderStatus.PROCESSING);
      const updatedSo1 = cancelRes.body.data.sellerOrders.find(
        (s: { id: string }) => s.id === so1.id,
      );
      const updatedSo2 = cancelRes.body.data.sellerOrders.find(
        (s: { id: string }) => s.id === so2.id,
      );
      expect(updatedSo1.status).toBe(SellerOrderStatus.CANCELLED);
      expect(updatedSo2.status).toBe(SellerOrderStatus.PENDING);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      const inv2 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant2.id },
      });
      expect(inv1.quantity).toBe(10);
      expect(inv2.quantity).toBe(5);

      // Giao nốt kiện còn lại: khách chỉ trả tiền kiện đó, không có gì để hoàn cho kiện đã hủy.
      for (const status of ['CONFIRMED', 'SHIPPING', 'DELIVERED']) {
        await request(app.getHttpServer())
          .patch(`/api/seller/orders/${so2.id}/status`)
          .set('Authorization', `Bearer ${ctx.seller2Token}`)
          .send({ status })
          .expect(200);
      }
      const finalOrder = await request(app.getHttpServer())
        .get(`/api/orders/${order.id}`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(200);
      expect(finalOrder.body.data.payment.status).toBe(PaymentStatus.PAID);
      expect(finalOrder.body.data.refund).toBeNull();

      const admin = await createTestUser(prisma, {
        email: 'admin14@test.local',
        roles: [Role.ADMIN],
      });
      const payments = await request(app.getHttpServer())
        .get('/api/admin/payments')
        .set(
          'Authorization',
          `Bearer ${await signAccessToken(jwt, admin, [Role.ADMIN])}`,
        )
        .expect(200);
      expect(payments.body.data).toHaveLength(1);
      expect(payments.body.data[0].refundableAmount).toBe(0);
      expect(payments.body.data[0].outstandingAmount).toBe(0);
    });
  });
});
