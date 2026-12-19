import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../src/generated/prisma/client';
import { PaymentsService } from '../src/modules/payments/payments.service';
import {
  formatVnpayDateGmt7,
  signVnpayParams,
  signVnpayPipeData,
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

/** Khóa giả chỉ dùng trong test này, không phải khóa VNPay thật. */
const TMN_CODE = 'E2ETMN01';
const HASH_SECRET = 'e2e-only-fake-vnpay-secret-0123456789';

const QUERYDR_RESPONSE_FIELDS = [
  'vnp_ResponseId',
  'vnp_Command',
  'vnp_ResponseCode',
  'vnp_Message',
  'vnp_TmnCode',
  'vnp_TxnRef',
  'vnp_Amount',
  'vnp_BankCode',
  'vnp_PayDate',
  'vnp_TransactionNo',
  'vnp_TransactionType',
  'vnp_TransactionStatus',
  'vnp_OrderInfo',
  'vnp_PromotionCode',
  'vnp_PromotionAmount',
];

interface FakeTransaction {
  amount: number;
  status: string;
  transactionNo: string;
}

/**
 * Cổng VNPay giả cho API querydr: kiểm chữ ký request như VNPay thật và trả
 * phản hồi đã ký. Giao dịch nào chưa có trong `transactions` thì trả mã 91.
 */
function startFakeVnpay() {
  const transactions = new Map<string, FakeTransaction>();
  const requests: Record<string, string>[] = [];
  /** `broken`: như sandbox thật từ 10/2026, trả mã 99 không chữ ký cho mọi yêu cầu. */
  const state = { broken: false };

  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf-8');
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as Record<string, string>;
      requests.push(body);
      if (state.broken) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            vnp_ResponseCode: '99',
            vnp_Message: 'Unexpected error',
          }),
        );
        return;
      }

      const expectedRequestHash = signVnpayPipeData(
        [
          body.vnp_RequestId,
          body.vnp_Version,
          body.vnp_Command,
          body.vnp_TmnCode,
          body.vnp_TxnRef,
          body.vnp_TransactionDate,
          body.vnp_CreateDate,
          body.vnp_IpAddr,
          body.vnp_OrderInfo,
        ],
        HASH_SECRET,
      );
      const txn = transactions.get(body.vnp_TxnRef);
      const responseCode =
        body.vnp_SecureHash !== expectedRequestHash ? '97' : txn ? '00' : '91';

      const response: Record<string, string> = {
        vnp_ResponseId: `resp${requests.length}`,
        vnp_Command: 'querydr',
        vnp_ResponseCode: responseCode,
        vnp_Message: responseCode === '00' ? 'QueryDR Success' : 'Error',
        vnp_TmnCode: TMN_CODE,
        vnp_TxnRef: body.vnp_TxnRef,
        vnp_Amount: txn ? String(txn.amount) : '',
        vnp_BankCode: 'NCB',
        vnp_PayDate: txn ? '20261216100500' : '',
        vnp_TransactionNo: txn?.transactionNo ?? '',
        vnp_TransactionType: '01',
        vnp_TransactionStatus: txn?.status ?? '',
        vnp_OrderInfo: body.vnp_OrderInfo,
        vnp_PromotionCode: '',
        vnp_PromotionAmount: '',
      };
      response.vnp_SecureHash = signVnpayPipeData(
        QUERYDR_RESPONSE_FIELDS.map((key) => response[key]),
        HASH_SECRET,
      );

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(response));
    });
  });

  return { server, transactions, requests, state };
}

describe('VNPay querydr reconciliation (e2e, cổng VNPay giả)', () => {
  jest.setTimeout(30_000);

  const fake = startFakeVnpay();
  const savedEnv: Record<string, string | undefined> = {};
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let paymentsService: PaymentsService;

  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      fake.server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = fake.server.address() as AddressInfo;

    const env = {
      VNPAY_TMN_CODE: TMN_CODE,
      VNPAY_HASH_SECRET: HASH_SECRET,
      VNPAY_API_URL: `http://127.0.0.1:${port}/merchant_webapi/api/transaction`,
    };
    for (const [key, value] of Object.entries(env)) {
      savedEnv[key] = process.env[key];
      process.env[key] = value;
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    paymentsService = app.get(PaymentsService);
  });

  afterAll(async () => {
    if (prisma) {
      await cleanCommerceDatabase(prisma);
    }
    if (app) {
      await app.close();
    }
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  beforeEach(async () => {
    await cleanCommerceDatabase(prisma);
    await ensureRoles(prisma);
    fake.transactions.clear();
    fake.requests.length = 0;
    fake.state.broken = false;
  });

  /** Khách đặt một đơn VNPay qua API, trả về đơn, payment và tồn kho ban đầu. */
  async function placeVnpayOrder() {
    const category = await createTestCategory(prisma, {
      name: 'Phụ kiện',
      slug: 'phu-kien',
    });
    const seller = await createTestSellerWithStore(prisma, {
      email: 'seller-querydr@test.local',
      storeName: 'Shop Querydr',
      storeSlug: 'shop-querydr',
    });
    const product = await createTestProduct(prisma, {
      storeId: seller.store.id,
      categoryId: category.id,
      name: 'Cáp sạc',
      slug: 'cap-sac',
      price: 120000,
      stock: 5,
      sku: 'CS-01',
    });
    const customer = await createTestUser(prisma, {
      email: 'customer-querydr@test.local',
      roles: [Role.CUSTOMER],
    });
    const address = await createTestAddress(prisma, customer.id);
    const token = await signAccessToken(jwt, customer, [Role.CUSTOMER]);
    const variantId = product.variants[0].id;

    const cartRes = await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ variantId, quantity: 2 })
      .expect(201);
    const orderRes = await request(app.getHttpServer())
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        cartItemIds: [cartRes.body.data.groups[0].items[0].id],
        addressId: address.id,
        paymentMethod: PaymentMethod.VNPAY,
      })
      .expect(201);

    const order = orderRes.body.data.order as {
      id: string;
      code: string;
      total: number;
      payment: { id: string };
    };
    return { order, paymentId: order.payment.id, variantId };
  }

  function signedReturnQuery(paymentId: string, amountVnd: number) {
    const base: Record<string, string> = {
      vnp_TmnCode: TMN_CODE,
      vnp_Amount: String(amountVnd * 100),
      vnp_TxnRef: paymentId,
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_TransactionNo: '14999001',
    };
    return { ...base, vnp_SecureHash: signVnpayParams(base, HASH_SECRET) };
  }

  it('should confirm the order from querydr when the customer returns and the IPN never comes', async () => {
    const { order, paymentId } = await placeVnpayOrder();
    fake.transactions.set(paymentId, {
      amount: order.total * 100,
      status: '00',
      transactionNo: '14999001',
    });

    const returnRes = await request(app.getHttpServer())
      .get('/api/payments/vnpay/return')
      .query(signedReturnQuery(paymentId, order.total))
      .expect(200);
    expect(returnRes.body.data).toEqual({
      orderId: order.id,
      orderCode: order.code,
      success: true,
      message: null,
    });

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(payment.status).toBe(PaymentStatus.PAID);
    expect(payment.providerTxnId).toBe('14999001');
    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(updatedOrder.status).toBe(OrderStatus.PROCESSING);

    // querydr gửi lại đúng vnp_CreateDate của URL thanh toán.
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0].vnp_TransactionDate).toBe(
      formatVnpayDateGmt7(payment.createdAt),
    );

    // IPN đến muộn sau đó vẫn idempotent.
    const ipnRes = await request(app.getHttpServer())
      .get('/api/payments/vnpay/ipn')
      .query(signedReturnQuery(paymentId, order.total))
      .expect(200);
    expect(ipnRes.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });
  });

  it('should record money paid through an old link after the customer asked to pay again', async () => {
    const { order, paymentId } = await placeVnpayOrder();
    // "Thanh toán lại" đóng lần đầu và mở một lần thanh toán mới.
    await prisma.payment.update({
      where: { id: paymentId },
      data: { status: PaymentStatus.FAILED },
    });
    const newer = await prisma.payment.create({
      data: {
        orderId: order.id,
        method: PaymentMethod.VNPAY,
        amount: order.total,
        status: PaymentStatus.PENDING,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    // Nhưng khách lại trả tiền ở tab cũ, và IPN không tới được.
    fake.transactions.set(paymentId, {
      amount: order.total * 100,
      status: '00',
      transactionNo: '14999003',
    });

    await request(app.getHttpServer())
      .get('/api/payments/vnpay/return')
      .query(signedReturnQuery(paymentId, order.total))
      .expect(200);

    const payments = await prisma.payment.findMany({
      where: { orderId: order.id },
    });
    const statusOf = (id: string) => payments.find((p) => p.id === id)?.status;
    expect(statusOf(paymentId)).toBe(PaymentStatus.PAID);
    expect(statusOf(newer.id)).toBe(PaymentStatus.FAILED);
    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(updatedOrder.status).toBe(OrderStatus.PROCESSING);
  });

  describe('when the querydr API itself is down', () => {
    const returnWith = (query: Record<string, string>) =>
      request(app.getHttpServer())
        .get('/api/payments/vnpay/return')
        .query(query);
    const paymentOf = (id: string) =>
      prisma.payment.findUniqueOrThrow({
        where: { id },
        include: { order: true },
      });

    it('should record the payment from the signed return URL, once', async () => {
      fake.state.broken = true;
      const { order, paymentId } = await placeVnpayOrder();
      const query = signedReturnQuery(paymentId, order.total);

      await returnWith(query).expect(200);
      const paid = await paymentOf(paymentId);
      expect(paid.status).toBe(PaymentStatus.PAID);
      expect(paid.providerTxnId).toBe('14999001');
      expect(paid.order.status).toBe(OrderStatus.PROCESSING);

      // Tải lại trang kết quả và IPN đến sau đều không ghi nhận thêm lần nào.
      await returnWith(query).expect(200);
      await request(app.getHttpServer())
        .get('/api/payments/vnpay/ipn')
        .query(query)
        .expect(200, { RspCode: '00', Message: 'Confirm Success' });
      expect((await paymentOf(paymentId)).paidAt).toEqual(paid.paidAt);
    });

    it('should not trust a tampered, failed or wrong-amount return URL', async () => {
      fake.state.broken = true;
      const { order, paymentId } = await placeVnpayOrder();

      await returnWith({
        ...signedReturnQuery(paymentId, order.total),
        vnp_TransactionNo: '1',
      }).expect(400);
      await returnWith(signedReturnQuery(paymentId, 10_000)).expect(200);

      const cancelled: Record<string, string> = {
        vnp_TmnCode: TMN_CODE,
        vnp_Amount: String(order.total * 100),
        vnp_TxnRef: paymentId,
        vnp_ResponseCode: '24',
        vnp_TransactionStatus: '02',
      };
      const res = await returnWith({
        ...cancelled,
        vnp_SecureHash: signVnpayParams(cancelled, HASH_SECRET),
      }).expect(200);
      expect(res.body.data).toMatchObject({
        success: false,
        message: 'bạn đã hủy giao dịch',
      });

      const payment = await paymentOf(paymentId);
      expect(payment.status).toBe(PaymentStatus.PENDING);
      expect(payment.order.status).toBe(OrderStatus.PENDING_PAYMENT);
    });

    it('should not override an answer VNPay did give', async () => {
      const { order, paymentId } = await placeVnpayOrder();
      fake.transactions.set(paymentId, {
        amount: order.total * 100,
        status: '07',
        transactionNo: '14999004',
      });

      await returnWith(signedReturnQuery(paymentId, order.total)).expect(200);
      expect((await paymentOf(paymentId)).status).toBe(PaymentStatus.PENDING);
    });
  });

  it('should record PAID instead of cancelling an overdue order that VNPay says is paid', async () => {
    const { order, paymentId, variantId } = await placeVnpayOrder();
    fake.transactions.set(paymentId, {
      amount: order.total * 100,
      status: '00',
      transactionNo: '14999002',
    });
    await prisma.payment.update({
      where: { id: paymentId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await expect(paymentsService.expirePendingPayments()).resolves.toBe(0);

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(payment.status).toBe(PaymentStatus.PAID);
    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(updatedOrder.status).toBe(OrderStatus.PROCESSING);
    // Không hoàn kho: hàng đã bán.
    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { variantId },
    });
    expect(inventory.quantity).toBe(3);
  });

  it('should still cancel an overdue order that VNPay has no transaction for', async () => {
    const { order, paymentId, variantId } = await placeVnpayOrder();
    await prisma.payment.update({
      where: { id: paymentId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await expect(paymentsService.expirePendingPayments()).resolves.toBe(1);

    expect(fake.requests).toHaveLength(1);
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(payment.status).toBe(PaymentStatus.EXPIRED);
    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(updatedOrder.status).toBe(OrderStatus.CANCELLED);
    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { variantId },
    });
    expect(inventory.quantity).toBe(5);
  });
});
