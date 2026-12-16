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

describe('Commerce API Challenger Probes (e2e)', () => {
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

  function makeSignedVnpayQuery(
    paymentId: string,
    amountVnd: number,
    responseCode = '00',
    transactionNo = '14129999',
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

  async function seedBaseScenario() {
    const category = await createTestCategory(prisma, {
      name: 'Điện tử',
      slug: 'dien-tu',
    });
    const seller1 = await createTestSellerWithStore(prisma, {
      email: 'challenger-s1@test.local',
      storeName: 'Store Alpha',
      storeSlug: 'store-alpha',
    });
    const seller2 = await createTestSellerWithStore(prisma, {
      email: 'challenger-s2@test.local',
      storeName: 'Store Beta',
      storeSlug: 'store-beta',
    });
    const product1 = await createTestProduct(prisma, {
      storeId: seller1.store.id,
      categoryId: category.id,
      name: 'Chuột không dây',
      slug: 'chuot-khong-day',
      price: 200000,
      stock: 10,
      sku: 'MOUSE-01',
      variantName: 'Đen',
    });
    const product2 = await createTestProduct(prisma, {
      storeId: seller2.store.id,
      categoryId: category.id,
      name: 'Bàn phím cơ',
      slug: 'ban-phim-co',
      price: 500000,
      stock: 10,
      sku: 'KB-01',
      variantName: 'Trắng',
    });
    const customer = await createTestUser(prisma, {
      email: 'challenger-c1@test.local',
      fullName: 'Nguyễn Văn Thử',
      roles: [Role.CUSTOMER],
    });
    const otherCustomer = await createTestUser(prisma, {
      email: 'challenger-c2@test.local',
      fullName: 'Lê Thị Khác',
      roles: [Role.CUSTOMER],
    });
    const address = await createTestAddress(prisma, customer.id);

    const customerToken = await signAccessToken(jwt, customer, [Role.CUSTOMER]);
    const otherCustomerToken = await signAccessToken(jwt, otherCustomer, [
      Role.CUSTOMER,
    ]);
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
      otherCustomer,
      address,
      customerToken,
      otherCustomerToken,
      seller1Token,
      seller2Token,
    };
  }

  async function seedOrderDirectly(input: {
    customerId: string;
    paymentMethod: PaymentMethod;
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
    expiresAt?: Date | null;
    stores: Array<{
      storeId: string;
      sellerOrderStatus?: SellerOrderStatus;
      items: Array<{
        productId: string;
        variantId: string;
        productName: string;
        variantName: string;
        sku: string;
        unitPrice: number;
        quantity: number;
      }>;
    }>;
  }) {
    const shippingFeePerStore = 30000;
    const subtotal = input.stores.reduce(
      (sum, s) =>
        sum + s.items.reduce((isum, i) => isum + i.unitPrice * i.quantity, 0),
      0,
    );
    const shippingFee = shippingFeePerStore * input.stores.length;
    const total = subtotal + shippingFee;
    const code = `ORD-TEST-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    for (const s of input.stores) {
      for (const item of s.items) {
        await prisma.inventory.update({
          where: { variantId: item.variantId },
          data: { quantity: { decrement: item.quantity } },
        });
      }
    }

    return prisma.order.create({
      data: {
        code,
        customerId: input.customerId,
        status: input.orderStatus,
        paymentMethod: input.paymentMethod,
        shippingName: 'Nguyễn Văn Thử',
        shippingPhone: '0901234567',
        shippingAddress: '12 Tạ Quang Bửu, Bách Khoa, Hai Bà Trưng, Hà Nội',
        subtotal,
        shippingFee,
        total,
        sellerOrders: {
          create: input.stores.map((s, idx) => {
            const sSub = s.items.reduce(
              (acc, i) => acc + i.unitPrice * i.quantity,
              0,
            );
            return {
              code: `${code}-${idx + 1}`,
              storeId: s.storeId,
              status: s.sellerOrderStatus ?? SellerOrderStatus.PENDING,
              subtotal: sSub,
              shippingFee: shippingFeePerStore,
              total: sSub + shippingFeePerStore,
              items: {
                create: s.items.map((i) => ({
                  productId: i.productId,
                  variantId: i.variantId,
                  productName: i.productName,
                  variantName: i.variantName,
                  sku: i.sku,
                  unitPrice: i.unitPrice,
                  quantity: i.quantity,
                  lineTotal: i.unitPrice * i.quantity,
                })),
              },
            };
          }),
        },
        payments: {
          create: [
            {
              method: input.paymentMethod,
              amount: total,
              status: input.paymentStatus,
              expiresAt: input.expiresAt ?? null,
            },
          ],
        },
      },
      include: {
        sellerOrders: { include: { items: true } },
        payments: true,
      },
    });
  }

  describe('1. Parallel Order Cancel Race', () => {
    it('5 concurrent POST /api/orders/:id/cancel -> 1x 200, 4x 409, stock restored exactly once', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PAID,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 3,
              },
            ],
          },
          {
            storeId: ctx.seller2.store.id,
            items: [
              {
                productId: ctx.product2.id,
                variantId: ctx.variant2.id,
                productName: ctx.product2.name,
                variantName: ctx.variant2.name,
                sku: ctx.variant2.sku,
                unitPrice: 500000,
                quantity: 4,
              },
            ],
          },
        ],
      });

      const responses = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          request(app.getHttpServer())
            .post(`/api/orders/${order.id}/cancel`)
            .set('Authorization', `Bearer ${ctx.customerToken}`)
            .send({ reason: `Hủy đồng thời ${idx}` }),
        ),
      );

      const ok = responses.filter((r) => r.status === 200);
      const conflicts = responses.filter((r) => r.status === 409);
      expect(ok).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      for (const c of conflicts) {
        expect(c.body.error.code).toBe('INVALID_STATUS_TRANSITION');
      }

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      const inv2 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant2.id },
      });
      expect(inv1.quantity).toBe(10);
      expect(inv2.quantity).toBe(10);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { payments: true, sellerOrders: true },
      });
      expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
      expect(
        dbOrder.sellerOrders.every(
          (so) => so.status === SellerOrderStatus.CANCELLED,
        ),
      ).toBe(true);
      expect(dbOrder.payments[0].status).toBe(PaymentStatus.REFUND_PENDING);
    });
  });

  describe('2. Parallel Confirm-Received Race', () => {
    it('5 concurrent confirm-received -> 1x 200, 4x 409, soldCount incremented exactly once', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.DELIVERED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 4,
              },
            ],
          },
        ],
      });
      const sellerOrderId = order.sellerOrders[0].id;

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer())
            .post(
              `/api/orders/${order.id}/seller-orders/${sellerOrderId}/confirm-received`,
            )
            .set('Authorization', `Bearer ${ctx.customerToken}`),
        ),
      );

      expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
      const conflicts = responses.filter((r) => r.status === 409);
      expect(conflicts).toHaveLength(4);
      for (const c of conflicts) {
        expect(c.body.error.code).toBe('INVALID_STATUS_TRANSITION');
      }

      const product = await prisma.product.findUniqueOrThrow({
        where: { id: ctx.product1.id },
      });
      expect(product.soldCount).toBe(4);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { payments: true },
      });
      expect(dbOrder.status).toBe(OrderStatus.COMPLETED);
      expect(dbOrder.payments[0].status).toBe(PaymentStatus.PAID);
    });
  });

  describe('3. Parallel Seller vs Seller / Seller vs Customer Status Races', () => {
    it('2 concurrent seller cancels -> exactly 1x 200, 1x 409, stock restored once', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.PENDING,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 3,
              },
            ],
          },
        ],
      });
      const sellerOrderId = order.sellerOrders[0].id;

      const responses = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${ctx.seller1Token}`)
          .send({ status: 'CANCELLED', reason: 'Hết hàng lần 1' }),
        request(app.getHttpServer())
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${ctx.seller1Token}`)
          .send({ status: 'CANCELLED', reason: 'Hết hàng lần 2' }),
      ]);

      expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
      expect(responses.filter((r) => r.status === 409)).toHaveLength(1);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inv1.quantity).toBe(10);
    });

    it('concurrent Seller cancel vs Customer cancel -> exactly 1x 200, 1x 409, stock restored once', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.PENDING,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 5,
              },
            ],
          },
        ],
      });
      const sellerOrderId = order.sellerOrders[0].id;

      const [sellerRes, customerRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${ctx.seller1Token}`)
          .send({ status: 'CANCELLED', reason: 'Seller hết hàng' }),
        request(app.getHttpServer())
          .post(`/api/orders/${order.id}/cancel`)
          .set('Authorization', `Bearer ${ctx.customerToken}`)
          .send({ reason: 'Khách đổi ý' }),
      ]);

      const statuses = [sellerRes.status, customerRes.status].sort();
      expect(statuses).toEqual([200, 409]);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inv1.quantity).toBe(10);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { payments: true },
      });
      expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
      expect(dbOrder.payments[0].status).toBe(PaymentStatus.CANCELLED);
    });

    it('concurrent Seller confirm vs Customer cancel -> exactly 1 succeeds, inventory consistent', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.PENDING,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 4,
              },
            ],
          },
        ],
      });
      const sellerOrderId = order.sellerOrders[0].id;

      const [confirmRes, cancelRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${ctx.seller1Token}`)
          .send({ status: 'CONFIRMED' }),
        request(app.getHttpServer())
          .post(`/api/orders/${order.id}/cancel`)
          .set('Authorization', `Bearer ${ctx.customerToken}`)
          .send({ reason: 'Khách hủy khi seller xác nhận' }),
      ]);

      expect([confirmRes.status, cancelRes.status].sort()).toEqual([200, 409]);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      const dbSo = await prisma.sellerOrder.findUniqueOrThrow({
        where: { id: sellerOrderId },
      });

      if (confirmRes.status === 200) {
        expect(dbSo.status).toBe(SellerOrderStatus.CONFIRMED);
        expect(inv1.quantity).toBe(6);
      } else {
        expect(dbSo.status).toBe(SellerOrderStatus.CANCELLED);
        expect(inv1.quantity).toBe(10);
      }
    });
  });

  describe('4. Parallel Payment Retry vs Signed VNPay IPN Race', () => {
    it('concurrent retry vs signed PAID IPN -> never leaves order with both PAID and stray PENDING payment', async () => {
      const ctx = await seedBaseScenario();
      const expiresAt = new Date(Date.now() + 15 * 60_000);
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PENDING_PAYMENT,
        paymentStatus: PaymentStatus.PENDING,
        expiresAt,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const initialPayment = order.payments[0];

      const [retryRes, ipnRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/payments/order/${order.id}/retry`)
          .set('Authorization', `Bearer ${ctx.customerToken}`),
        request(app.getHttpServer())
          .get('/api/payments/vnpay/ipn')
          .query(makeSignedVnpayQuery(initialPayment.id, order.total, '00')),
      ]);

      expect(ipnRes.status).toBe(200);
      const payments = await prisma.payment.findMany({
        where: { orderId: order.id },
        orderBy: [{ createdAt: 'asc' }],
      });
      const paidPayments = payments.filter(
        (p) => p.status === PaymentStatus.PAID,
      );
      const pendingPayments = payments.filter(
        (p) => p.status === PaymentStatus.PENDING,
      );

      // Không bao giờ được phép vừa có PAID vừa có PENDING sót lại
      expect(paidPayments.length + pendingPayments.length).toBeLessThanOrEqual(
        1,
      );

      if (ipnRes.body.RspCode === '00') {
        // Tiền đã về nên đơn có đúng một payment PAID. Nếu retry kịp tạo link
        // thanh toán mới thì link đó phải bị đóng lại, không để khách trả hai lần.
        expect(paidPayments).toHaveLength(1);
        expect(pendingPayments).toHaveLength(0);
        if (retryRes.status === 409) {
          // IPN xử lý trước: retry bị từ chối.
          expect(retryRes.body.error.code).toBe('ORDER_ALREADY_PAID');
        } else {
          // Retry xử lý trước: IPN đến sau vẫn ghi nhận tiền và đóng link mới.
          expect(retryRes.status).toBe(201);
        }
      } else {
        expect(ipnRes.body.RspCode).toBe('02');
        expect(retryRes.status).toBe(201);
        expect(paidPayments).toHaveLength(0);
        expect(pendingPayments).toHaveLength(1);
      }
    });

    it('5 concurrent identical PAID IPNs -> all RspCode 00, 1x PAID payment, 1x PAYMENT_SUCCEEDED notification', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PENDING_PAYMENT,
        paymentStatus: PaymentStatus.PENDING,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const payment = order.payments[0];
      const ipnQuery = makeSignedVnpayQuery(payment.id, order.total, '00');

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer())
            .get('/api/payments/vnpay/ipn')
            .query(ipnQuery),
        ),
      );

      // Mọi IPN của cùng một giao dịch thành công đều trả 00 (idempotent, doc 03
      // mục 6.10) nhưng chỉ một lần được ghi nhận tiền và thông báo cho khách.
      const rspCodes = responses.map((r) => r.body.RspCode);
      expect(rspCodes).toEqual(['00', '00', '00', '00', '00']);

      const dbPayments = await prisma.payment.findMany({
        where: { orderId: order.id },
      });
      expect(
        dbPayments.filter((p) => p.status === PaymentStatus.PAID),
      ).toHaveLength(1);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      expect(dbOrder.status).toBe(OrderStatus.PROCESSING);

      const notifs = await prisma.notification.findMany({
        where: {
          userId: ctx.customer.id,
          type: NotificationType.PAYMENT_SUCCEEDED,
        },
      });
      expect(notifs).toHaveLength(1);
    });

    /**
     * Tiền về sau khi payment đã hết hạn nhưng đơn vẫn chờ thanh toán (job hết
     * hạn chưa kịp hủy đơn): phải ghi nhận PAID để khách không mất tiền.
     */
    it('signed PAID IPN after the payment expired -> payment PAID, order PROCESSING', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PENDING_PAYMENT,
        paymentStatus: PaymentStatus.EXPIRED,
        expiresAt: new Date(Date.now() - 60_000),
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const payment = order.payments[0];

      const res = await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query(makeSignedVnpayQuery(payment.id, order.total, '00'))
        .expect(200);

      expect(res.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      const dbPayment = await prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      expect(dbPayment.status).toBe(PaymentStatus.PAID);
      expect(dbPayment.paidAt).not.toBeNull();
      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      expect(dbOrder.status).toBe(OrderStatus.PROCESSING);
    });

    /**
     * Tiền về sau khi đơn đã bị hủy: không hồi sinh đơn (kho đã hoàn), nhưng
     * phải đánh dấu REFUND_PENDING để Admin hoàn tiền cho khách.
     */
    it('signed PAID IPN after the order was cancelled -> payment REFUND_PENDING, order stays CANCELLED', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.CANCELLED,
        paymentStatus: PaymentStatus.EXPIRED,
        expiresAt: new Date(Date.now() - 60_000),
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.CANCELLED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const payment = order.payments[0];

      const res = await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query(makeSignedVnpayQuery(payment.id, order.total, '00'))
        .expect(200);

      expect(res.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      const dbPayment = await prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      expect(dbPayment.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(dbPayment.providerTxnId).not.toBeNull();
      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
    });
  });

  describe('5. Parallel expirePendingPayments() Calls & Retry Boundaries', () => {
    it('3 concurrent expirePendingPayments() calls -> inventory restored once, order cancelled once', async () => {
      const ctx = await seedBaseScenario();
      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PENDING_PAYMENT,
        paymentStatus: PaymentStatus.PENDING,
        expiresAt: new Date(Date.now() - 60_000),
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 4,
              },
            ],
          },
        ],
      });

      const counts = await Promise.all([
        paymentsService.expirePendingPayments(new Date()),
        paymentsService.expirePendingPayments(new Date()),
        paymentsService.expirePendingPayments(new Date()),
      ]);

      expect(counts.reduce((a, b) => a + b, 0)).toBe(1);

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inv1.quantity).toBe(10);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { sellerOrders: true, payments: true },
      });
      expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
      expect(dbOrder.sellerOrders[0].status).toBe(SellerOrderStatus.CANCELLED);
      expect(dbOrder.payments[0].status).toBe(PaymentStatus.EXPIRED);
    });

    it('rejects retry on COD order (409 PAYMENT_METHOD_NOT_ONLINE) and already PAID order (409 ORDER_ALREADY_PAID)', async () => {
      const ctx = await seedBaseScenario();
      const codOrder = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });

      const paidVnpayOrder = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PAID,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        stores: [
          {
            storeId: ctx.seller2.store.id,
            items: [
              {
                productId: ctx.product2.id,
                variantId: ctx.variant2.id,
                productName: ctx.product2.name,
                variantName: ctx.variant2.name,
                sku: ctx.variant2.sku,
                unitPrice: 500000,
                quantity: 1,
              },
            ],
          },
        ],
      });

      const codRes = await request(app.getHttpServer())
        .post(`/api/payments/order/${codOrder.id}/retry`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(409);
      expect(codRes.body.error.code).toBe('PAYMENT_METHOD_NOT_ONLINE');

      const paidRes = await request(app.getHttpServer())
        .post(`/api/payments/order/${paidVnpayOrder.id}/retry`)
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .expect(409);
      expect(paidRes.body.error.code).toBe('ORDER_ALREADY_PAID');
    });
  });

  describe('6. Multi-Item Deadlock-Ordering Test', () => {
    it('concurrent checkouts buying the SAME 2 variants in opposite cart order -> zero deadlocks, consistent inventory', async () => {
      const ctx = await seedBaseScenario();
      // Stock = 3 cho mỗi biến thể; mỗi người mua 2 -> đúng 1 người thắng, 1 người 409 INSUFFICIENT_STOCK, zero 500/deadlock
      await prisma.inventory.updateMany({
        where: { variantId: { in: [ctx.variant1.id, ctx.variant2.id] } },
        data: { quantity: 3 },
      });

      const address2 = await createTestAddress(prisma, ctx.otherCustomer.id);

      const cart1 = await prisma.cart.create({
        data: {
          userId: ctx.customer.id,
          items: {
            create: [
              { variantId: ctx.variant1.id, quantity: 2 },
              { variantId: ctx.variant2.id, quantity: 2 },
            ],
          },
        },
        include: { items: true },
      });
      const cart2 = await prisma.cart.create({
        data: {
          userId: ctx.otherCustomer.id,
          items: {
            create: [
              { variantId: ctx.variant2.id, quantity: 2 },
              { variantId: ctx.variant1.id, quantity: 2 },
            ],
          },
        },
        include: { items: true },
      });

      const c1A = cart1.items.find((i) => i.variantId === ctx.variant1.id)!.id;
      const c1B = cart1.items.find((i) => i.variantId === ctx.variant2.id)!.id;
      const c2A = cart2.items.find((i) => i.variantId === ctx.variant1.id)!.id;
      const c2B = cart2.items.find((i) => i.variantId === ctx.variant2.id)!.id;

      // Truyền thứ tự ngược nhau rõ ràng
      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/orders')
          .set('Authorization', `Bearer ${ctx.customerToken}`)
          .send({
            cartItemIds: [c1A, c1B],
            addressId: ctx.address.id,
            paymentMethod: PaymentMethod.COD,
          }),
        request(app.getHttpServer())
          .post('/api/orders')
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`)
          .send({
            cartItemIds: [c2B, c2A],
            addressId: address2.id,
            paymentMethod: PaymentMethod.COD,
          }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const loser = res1.status === 409 ? res1 : res2;
      expect(loser.body.error.code).toBe('INSUFFICIENT_STOCK');

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      const inv2 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant2.id },
      });
      expect(inv1.quantity).toBe(1);
      expect(inv2.quantity).toBe(1);
    });

    it('5 concurrent checkouts of the SAME cart (double click, two tabs) -> exactly 1 order, stock decreased once', async () => {
      const ctx = await seedBaseScenario();
      const cart = await prisma.cart.create({
        data: {
          userId: ctx.customer.id,
          items: {
            create: [
              { variantId: ctx.variant1.id, quantity: 2 },
              { variantId: ctx.variant2.id, quantity: 1 },
            ],
          },
        },
        include: { items: true },
      });
      const cartItemIds = cart.items.map((item) => item.id);

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer())
            .post('/api/orders')
            .set('Authorization', `Bearer ${ctx.customerToken}`)
            .send({
              cartItemIds,
              addressId: ctx.address.id,
              paymentMethod: PaymentMethod.COD,
            }),
        ),
      );

      const created = responses.filter((res) => res.status === 201);
      const rejected = responses.filter((res) => res.status !== 201);
      expect(created).toHaveLength(1);
      expect(rejected).toHaveLength(4);
      for (const res of rejected) {
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('CART_EMPTY');
      }

      expect(
        await prisma.order.count({ where: { customerId: ctx.customer.id } }),
      ).toBe(1);
      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      const inv2 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant2.id },
      });
      expect(inv1.quantity).toBe(8);
      expect(inv2.quantity).toBe(9);
    });
  });

  describe('7. Security (Mass Assignment, IDOR) & Boundary Probes', () => {
    it('rejects mass assignment fields with 400 VALIDATION_ERROR across Cart, Orders, Seller Orders, Inventory, Reviews', async () => {
      const ctx = await seedBaseScenario();
      const cart = await prisma.cart.create({
        data: {
          userId: ctx.customer.id,
          items: { create: [{ variantId: ctx.variant1.id, quantity: 1 }] },
        },
        include: { items: true },
      });
      const cartItemId = cart.items[0].id;

      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.DELIVERED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const sellerOrderId = order.sellerOrders[0].id;
      const orderItemId = order.sellerOrders[0].items[0].id;

      const probes = await Promise.all([
        request(app.getHttpServer())
          .post('/api/cart/items')
          .set('Authorization', `Bearer ${ctx.customerToken}`)
          .send({
            variantId: ctx.variant1.id,
            quantity: 1,
            unitPrice: 1,
          }),
        request(app.getHttpServer())
          .post('/api/orders')
          .set('Authorization', `Bearer ${ctx.customerToken}`)
          .send({
            cartItemIds: [cartItemId],
            addressId: ctx.address.id,
            paymentMethod: PaymentMethod.COD,
            unitPrice: 1,
            total: 1,
            status: 'COMPLETED',
            storeId: ctx.seller1.store.id,
          }),
        request(app.getHttpServer())
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${ctx.seller1Token}`)
          .send({ status: 'CONFIRMED', storeId: ctx.seller2.store.id }),
        request(app.getHttpServer())
          .patch(`/api/seller/inventory/${ctx.variant1.id}`)
          .set('Authorization', `Bearer ${ctx.seller1Token}`)
          .send({ quantity: 5, storeId: ctx.seller2.store.id }),
        request(app.getHttpServer())
          .post('/api/reviews')
          .set('Authorization', `Bearer ${ctx.customerToken}`)
          .send({
            orderItemId,
            rating: 5,
            isHidden: true,
            userId: ctx.otherCustomer.id,
          }),
      ]);

      for (const res of probes) {
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('enforces strict 404 IDOR isolation across cart, orders, payments, seller orders, inventory, and reviews', async () => {
      const ctx = await seedBaseScenario();
      const otherCart = await prisma.cart.create({
        data: {
          userId: ctx.customer.id,
          items: { create: [{ variantId: ctx.variant1.id, quantity: 1 }] },
        },
        include: { items: true },
      });
      const cartItemId = otherCart.items[0].id;

      const order = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PAID,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.DELIVERED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const sellerOrderId = order.sellerOrders[0].id;
      const orderItemId = order.sellerOrders[0].items[0].id;
      const review = await prisma.review.create({
        data: {
          orderItemId,
          productId: ctx.product1.id,
          userId: ctx.customer.id,
          rating: 5,
          comment: 'Tốt',
        },
      });

      const idorResponses = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/cart/items/${cartItemId}`)
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`)
          .send({ quantity: 2 }),
        request(app.getHttpServer())
          .delete(`/api/cart/items/${cartItemId}`)
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`),
        request(app.getHttpServer())
          .post(`/api/orders/${order.id}/cancel`)
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`)
          .send({ reason: 'IDOR' }),
        request(app.getHttpServer())
          .post(
            `/api/orders/${order.id}/seller-orders/${sellerOrderId}/confirm-received`,
          )
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`),
        request(app.getHttpServer())
          .post(`/api/payments/order/${order.id}/retry`)
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`),
        request(app.getHttpServer())
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${ctx.seller2Token}`)
          .send({ status: 'CANCELLED', reason: 'IDOR' }),
        request(app.getHttpServer())
          .patch(`/api/seller/inventory/${ctx.variant1.id}`)
          .set('Authorization', `Bearer ${ctx.seller2Token}`)
          .send({ quantity: 0 }),
        request(app.getHttpServer())
          .post('/api/reviews')
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`)
          .send({ orderItemId, rating: 1 }),
        request(app.getHttpServer())
          .patch(`/api/reviews/${review.id}`)
          .set('Authorization', `Bearer ${ctx.otherCustomerToken}`)
          .send({ rating: 1 }),
      ]);

      for (const res of idorResponses) {
        expect(res.status).toBe(404);
      }
    });

    it('rejects partial cancel (409) on PENDING_PAYMENT multi-store VNPay order and seller cancel without reason (400)', async () => {
      const ctx = await seedBaseScenario();
      const vnpayOrder = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.VNPAY,
        orderStatus: OrderStatus.PENDING_PAYMENT,
        paymentStatus: PaymentStatus.PENDING,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 2,
              },
            ],
          },
          {
            storeId: ctx.seller2.store.id,
            items: [
              {
                productId: ctx.product2.id,
                variantId: ctx.variant2.id,
                productName: ctx.product2.name,
                variantName: ctx.variant2.name,
                sku: ctx.variant2.sku,
                unitPrice: 500000,
                quantity: 1,
              },
            ],
          },
        ],
      });

      const partialCancelRes = await request(app.getHttpServer())
        .post(
          `/api/orders/${vnpayOrder.id}/seller-orders/${vnpayOrder.sellerOrders[0].id}/cancel`,
        )
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({ reason: 'Hủy 1 phần' })
        .expect(409);
      expect(partialCancelRes.body.error.code).toBe(
        'INVALID_STATUS_TRANSITION',
      );

      const inv1 = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inv1.quantity).toBe(8);

      // Seller cancel without reason on PROCESSING order -> 400 VALIDATION_ERROR
      const codOrder = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });

      const emptyReasonRes = await request(app.getHttpServer())
        .patch(`/api/seller/orders/${codOrder.sellerOrders[0].id}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'CANCELLED', reason: '   ' })
        .expect(400);
      expect(emptyReasonRes.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('enforces review 7-day edit window (REVIEW_EDIT_EXPIRED), non-delivered block, duplicate block, and rating rounding excluding hidden reviews', async () => {
      const ctx = await seedBaseScenario();
      const buyer2 = await createTestUser(prisma, {
        email: 'rev-b2@test.local',
        roles: [Role.CUSTOMER],
      });
      const buyer3 = await createTestUser(prisma, {
        email: 'rev-b3@test.local',
        roles: [Role.CUSTOMER],
      });
      const buyer4 = await createTestUser(prisma, {
        email: 'rev-b4@test.local',
        roles: [Role.CUSTOMER],
      });

      // 1) Non-delivered item -> 403 REVIEW_NOT_ALLOWED
      const pendingOrder = await seedOrderDirectly({
        customerId: ctx.customer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.PROCESSING,
        paymentStatus: PaymentStatus.PENDING,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.SHIPPING,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const notDeliveredRes = await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${ctx.customerToken}`)
        .send({
          orderItemId: pendingOrder.sellerOrders[0].items[0].id,
          rating: 5,
        })
        .expect(403);
      expect(notDeliveredRes.body.error.code).toBe('REVIEW_NOT_ALLOWED');

      // 2) Seed 2 visible reviews (5, 4) + 1 hidden review (1) for product1, then create 3rd visible review (4) via API
      const o1 = await seedOrderDirectly({
        customerId: ctx.otherCustomer.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.COMPLETED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const o2 = await seedOrderDirectly({
        customerId: buyer2.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.COMPLETED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const o3 = await seedOrderDirectly({
        customerId: buyer3.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.COMPLETED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });
      const o4 = await seedOrderDirectly({
        customerId: buyer4.id,
        paymentMethod: PaymentMethod.COD,
        orderStatus: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        stores: [
          {
            storeId: ctx.seller1.store.id,
            sellerOrderStatus: SellerOrderStatus.COMPLETED,
            items: [
              {
                productId: ctx.product1.id,
                variantId: ctx.variant1.id,
                productName: ctx.product1.name,
                variantName: ctx.variant1.name,
                sku: ctx.variant1.sku,
                unitPrice: 200000,
                quantity: 1,
              },
            ],
          },
        ],
      });

      await prisma.review.createMany({
        data: [
          {
            orderItemId: o1.sellerOrders[0].items[0].id,
            productId: ctx.product1.id,
            userId: ctx.otherCustomer.id,
            rating: 5,
            isHidden: false,
          },
          {
            orderItemId: o2.sellerOrders[0].items[0].id,
            productId: ctx.product1.id,
            userId: buyer2.id,
            rating: 4,
            isHidden: false,
          },
          {
            orderItemId: o3.sellerOrders[0].items[0].id,
            productId: ctx.product1.id,
            userId: buyer3.id,
            rating: 1,
            isHidden: true,
          },
        ],
      });

      const buyer4Token = await signAccessToken(jwt, buyer4, [Role.CUSTOMER]);
      const buyer4ItemId = o4.sellerOrders[0].items[0].id;

      const createdRev = await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${buyer4Token}`)
        .send({ orderItemId: buyer4ItemId, rating: 4, comment: 'Ổn' })
        .expect(201);
      const reviewId = createdRev.body.data.id;

      // Duplicate -> 409 REVIEW_ALREADY_EXISTS
      const dupRes = await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${buyer4Token}`)
        .send({ orderItemId: buyer4ItemId, rating: 5 })
        .expect(409);
      expect(dupRes.body.error.code).toBe('REVIEW_ALREADY_EXISTS');

      // Rating avg over visible only: (5 + 4 + 4) / 3 = 4.33
      const productAfter = await prisma.product.findUniqueOrThrow({
        where: { id: ctx.product1.id },
      });
      expect(productAfter.ratingCount).toBe(3);
      expect(Number(productAfter.ratingAvg)).toBe(4.33);

      const listRes = await request(app.getHttpServer())
        .get(`/api/products/${ctx.product1.id}/reviews`)
        .expect(200);
      expect(listRes.body.meta.summary).toEqual({
        ratingAvg: 4.33,
        ratingCount: 3,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 },
      });

      // 7-day edit window expired -> 403 REVIEW_EDIT_EXPIRED
      await prisma.review.update({
        where: { id: reviewId },
        data: {
          createdAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000 - 60_000),
        },
      });
      const expiredEdit = await request(app.getHttpServer())
        .patch(`/api/reviews/${reviewId}`)
        .set('Authorization', `Bearer ${buyer4Token}`)
        .send({ rating: 2 })
        .expect(403);
      expect(expiredEdit.body.error.code).toBe('REVIEW_EDIT_EXPIRED');
    });
  });
});
