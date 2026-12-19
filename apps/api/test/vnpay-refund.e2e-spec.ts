import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import {
  PaymentMethod,
  PaymentStatus,
  RefundMethod,
  RefundStatus,
} from '../src/generated/prisma/client';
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
const TMN_CODE = 'E2ETMN02';
const HASH_SECRET = 'e2e-only-fake-vnpay-refund-secret-0123456789';

const REFUND_REQUEST_FIELDS = [
  'vnp_RequestId',
  'vnp_Version',
  'vnp_Command',
  'vnp_TmnCode',
  'vnp_TransactionType',
  'vnp_TxnRef',
  'vnp_Amount',
  'vnp_TransactionNo',
  'vnp_TransactionDate',
  'vnp_CreateBy',
  'vnp_CreateDate',
  'vnp_IpAddr',
  'vnp_OrderInfo',
];
const REFUND_RESPONSE_FIELDS = [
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
];

type FakeReply =
  { code: string; status?: string; badSignature?: boolean } | 'http-500';

/** Cổng VNPay giả cho API refund: kiểm chữ ký request và trả phản hồi đã ký. */
function startFakeVnpay() {
  const requests: Record<string, string>[] = [];
  const state: {
    reply: FakeReply;
    /** Chạy trước khi trả lời, để chen thao tác khác vào lúc đang chờ VNPay. */
    beforeReply?: () => Promise<void>;
  } = { reply: { code: '00', status: '05' } };

  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf-8');
    });
    req.on('end', () => {
      void (async () => {
        const body = JSON.parse(raw) as Record<string, string>;
        requests.push(body);
        await state.beforeReply?.();

        if (state.reply === 'http-500') {
          res.writeHead(500).end();
          return;
        }
        const validHash =
          body.vnp_SecureHash ===
          signVnpayPipeData(
            REFUND_REQUEST_FIELDS.map((key) => body[key]),
            HASH_SECRET,
          );
        const response: Record<string, string> = {
          vnp_ResponseId: `resp${requests.length}`,
          vnp_Command: 'refund',
          vnp_ResponseCode: validHash ? state.reply.code : '97',
          vnp_Message: 'fake',
          vnp_TmnCode: TMN_CODE,
          vnp_TxnRef: body.vnp_TxnRef,
          vnp_Amount: body.vnp_Amount,
          vnp_BankCode: 'NCB',
          vnp_PayDate: '20261219100500',
          vnp_TransactionNo: `1500000${requests.length}`,
          vnp_TransactionType: body.vnp_TransactionType,
          vnp_TransactionStatus: state.reply.status ?? '',
          vnp_OrderInfo: body.vnp_OrderInfo,
        };
        response.vnp_SecureHash = state.reply.badSignature
          ? 'f'.repeat(128)
          : signVnpayPipeData(
              REFUND_RESPONSE_FIELDS.map((key) => response[key]),
              HASH_SECRET,
            );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(response));
      })();
    });
  });

  return { server, requests, state };
}

describe('VNPay refunds (e2e, cổng VNPay giả)', () => {
  jest.setTimeout(30_000);

  const fake = startFakeVnpay();
  const savedEnv: Record<string, string | undefined> = {};
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let adminToken: string;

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

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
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
    fake.requests.length = 0;
    fake.state.reply = { code: '00', status: '05' };
    fake.state.beforeReply = undefined;
    const admin = await createTestUser(prisma, {
      email: 'admin-refund@test.local',
      roles: [Role.ADMIN],
    });
    adminToken = await signAccessToken(jwt, admin, [Role.ADMIN]);
  });

  const http = () => request(app.getHttpServer());
  const refundViaVnpay = (paymentId: string) =>
    http()
      .post(`/api/admin/payments/${paymentId}/refund/vnpay`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
  const refundManually = (paymentId: string, note?: string) =>
    http()
      .patch(`/api/admin/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(note ? { note } : {});
  const resolveRefund = (
    paymentId: string,
    refundId: string,
    succeeded: boolean,
  ) =>
    http()
      .patch(`/api/admin/payments/${paymentId}/refunds/${refundId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ succeeded, note: 'Đã tra cứu trên cổng VNPay' });
  const cancelPackage = (sellerOrderId: string) =>
    http()
      .post(`/api/admin/seller-orders/${sellerOrderId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Shop hết hàng' })
      .expect(200);
  const paymentStatus = async (id: string) =>
    (await prisma.payment.findUniqueOrThrow({ where: { id } })).status;

  function signedIpn(paymentId: string, amountVnd: number, txnNo: string) {
    const base: Record<string, string> = {
      vnp_TmnCode: TMN_CODE,
      vnp_Amount: String(amountVnd * 100),
      vnp_TxnRef: paymentId,
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_TransactionNo: txnNo,
    };
    return { ...base, vnp_SecureHash: signVnpayParams(base, HASH_SECRET) };
  }

  /** Khách mua ở hai shop, trả tiền VNPay xong (IPN hợp lệ). */
  async function placePaidTwoStoreOrder() {
    const category = await createTestCategory(prisma, {
      name: 'Phụ kiện',
      slug: 'phu-kien',
    });
    const customer = await createTestUser(prisma, {
      email: 'customer-refund@test.local',
      roles: [Role.CUSTOMER],
    });
    const address = await createTestAddress(prisma, customer.id);
    const customerToken = await signAccessToken(jwt, customer, [Role.CUSTOMER]);

    const cartItemIds = new Set<string>();
    for (const [index, price] of [100_000, 200_000].entries()) {
      const seller = await createTestSellerWithStore(prisma, {
        email: `seller-refund-${index}@test.local`,
        storeName: `Shop ${index}`,
        storeSlug: `shop-refund-${index}`,
      });
      const product = await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: `Sản phẩm ${index}`,
        slug: `san-pham-${index}`,
        price,
        stock: 5,
        sku: `RF-${index}`,
      });
      const cartRes = await http()
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ variantId: product.variants[0].id, quantity: 1 })
        .expect(201);
      for (const group of cartRes.body.data.groups as Array<{
        items: Array<{ id: string }>;
      }>) {
        group.items.forEach((item) => cartItemIds.add(item.id));
      }
    }

    const orderRes = await http()
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        cartItemIds: [...cartItemIds],
        addressId: address.id,
        paymentMethod: PaymentMethod.VNPAY,
      })
      .expect(201);
    const order = orderRes.body.data.order as {
      id: string;
      total: number;
      payment: { id: string };
      sellerOrders: Array<{ id: string; total: number }>;
    };
    expect(order.sellerOrders).toHaveLength(2);
    await http()
      .get('/api/payments/vnpay/ipn')
      .query(signedIpn(order.payment.id, order.total, '14888001'))
      .expect(200, { RspCode: '00', Message: 'Confirm Success' });

    return {
      order,
      paymentId: order.payment.id,
      customer,
      customerToken,
      packages: order.sellerOrders,
    };
  }

  it('should refund only the cancelled package, then the next one when it is cancelled later', async () => {
    const { order, paymentId, packages, customer, customerToken } =
      await placePaidTwoStoreOrder();
    await cancelPackage(packages[0].id);
    expect(await paymentStatus(paymentId)).toBe(PaymentStatus.REFUND_PENDING);

    const first = await refundViaVnpay(paymentId).expect(200);
    expect(first.body.data).toMatchObject({
      status: PaymentStatus.REFUNDED,
      refundableAmount: packages[0].total,
      refundedAmount: packages[0].total,
      outstandingAmount: 0,
      refunds: [
        {
          method: RefundMethod.VNPAY,
          status: RefundStatus.SUCCEEDED,
          amount: packages[0].total,
          providerTxnId: '15000001',
        },
      ],
    });

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { refunds: true },
    });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({
      vnp_Command: 'refund',
      vnp_TransactionType: '03',
      vnp_TxnRef: paymentId,
      vnp_Amount: String(packages[0].total * 100),
      vnp_TransactionNo: '14888001',
      vnp_TransactionDate: formatVnpayDateGmt7(payment.createdAt),
      vnp_RequestId: payment.refunds[0].id.replace(/-/g, ''),
    });
    expect(fake.requests[0].vnp_CreateBy).toMatch(/^admin[0-9a-f]{8}$/);

    // Kiện thứ hai hủy SAU KHI đã hoàn xong kiện đầu: vẫn phải hoàn tiếp cho khách.
    await cancelPackage(packages[1].id);
    expect(await paymentStatus(paymentId)).toBe(PaymentStatus.REFUND_PENDING);
    const detail = await http()
      .get(`/api/orders/${order.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(detail.body.data.refund).toEqual({
      pendingAmount: packages[1].total,
      refundedAmount: packages[0].total,
    });

    const second = await refundViaVnpay(paymentId).expect(200);
    expect(second.body.data).toMatchObject({
      status: PaymentStatus.REFUNDED,
      refundedAmount: order.total,
      outstandingAmount: 0,
    });
    expect(second.body.data.refunds).toHaveLength(2);
    expect(fake.requests[1]).toMatchObject({
      vnp_TransactionType: '03',
      vnp_Amount: String(packages[1].total * 100),
    });

    const notifications = await prisma.notification.findMany({
      where: { userId: customer.id, type: 'PAYMENT_REFUNDED' },
    });
    expect(notifications).toHaveLength(2);
  });

  it('should send a full refund when the customer cancels the whole order', async () => {
    const { order, paymentId, customerToken } = await placePaidTwoStoreOrder();
    await http()
      .post(`/api/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Đổi ý' })
      .expect(200);

    const res = await refundViaVnpay(paymentId).expect(200);
    expect(res.body.data.status).toBe(PaymentStatus.REFUNDED);
    expect(fake.requests[0]).toMatchObject({
      vnp_TransactionType: '02',
      vnp_Amount: String(order.total * 100),
    });

    // Đã hoàn đủ: không gửi thêm yêu cầu nào nữa.
    const again = await refundViaVnpay(paymentId).expect(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(fake.requests).toHaveLength(1);
  });

  it.each<[string, FakeReply, string]>([
    ['code 95', { code: '95' }, 'VNPay từ chối hoàn giao dịch này'],
    [
      'transaction status 09',
      { code: '00', status: '09' },
      'Yêu cầu hoàn bị từ chối (trạng thái 09)',
    ],
  ])(
    'should keep the payment refundable when VNPay rejects with %s',
    async (_name, reply, message) => {
      const { paymentId, packages } = await placePaidTwoStoreOrder();
      await cancelPackage(packages[0].id);

      fake.state.reply = reply;
      const rejected = await refundViaVnpay(paymentId).expect(200);
      expect(rejected.body.data).toMatchObject({
        status: PaymentStatus.REFUND_PENDING,
        outstandingAmount: packages[0].total,
        refunds: [
          {
            status: RefundStatus.FAILED,
            message,
          },
        ],
      });

      // Admin chuyển khoản tay rồi xác nhận.
      const manual = await refundManually(paymentId, 'FT26353001').expect(200);
      expect(manual.body.data).toMatchObject({
        status: PaymentStatus.REFUNDED,
        refundedAmount: packages[0].total,
      });
      expect(manual.body.data.refunds[0]).toMatchObject({
        method: RefundMethod.MANUAL,
        status: RefundStatus.SUCCEEDED,
        note: 'FT26353001',
      });
    },
  );

  it.each<[string, FakeReply]>([
    ['an HTTP 500', 'http-500'],
    ['code 94 (duplicate request)', { code: '94' }],
    ['code 99 (other error)', { code: '99' }],
    [
      'a response with a forged signature',
      { code: '00', status: '05', badSignature: true },
    ],
  ])(
    'should block any further refund until an admin concludes %s',
    async (_name, reply) => {
      const { paymentId, packages } = await placePaidTwoStoreOrder();
      await cancelPackage(packages[0].id);

      fake.state.reply = reply;
      const unknown = await refundViaVnpay(paymentId).expect(200);
      expect(unknown.body.data).toMatchObject({
        status: PaymentStatus.REFUND_PENDING,
        refundedAmount: 0,
        refunds: [{ status: RefundStatus.PENDING }],
      });
      const refundId = unknown.body.data.refunds[0].id as string;

      // Không biết VNPay đã hoàn chưa: cả hai cách hoàn đều bị chặn.
      fake.state.reply = { code: '00', status: '05' };
      for (const attempt of [
        refundViaVnpay(paymentId),
        refundManually(paymentId),
      ]) {
        const res = await attempt.expect(409);
        expect(res.body.error.code).toBe('REFUND_IN_PROGRESS');
      }
      expect(fake.requests).toHaveLength(1);

      // Vừa gửi xong thì chưa được tự kết luận.
      const tooEarly = await resolveRefund(paymentId, refundId, false);
      expect(tooEarly.status).toBe(409);
      expect(tooEarly.body.error.code).toBe('REFUND_IN_PROGRESS');
      await prisma.refund.update({
        where: { id: refundId },
        data: { createdAt: new Date(Date.now() - 120_000) },
      });

      // Cổng VNPay cho thấy chưa hoàn: kết luận thất bại rồi gửi yêu cầu mới.
      const failed = await resolveRefund(paymentId, refundId, false).expect(
        200,
      );
      expect(failed.body.data.status).toBe(PaymentStatus.REFUND_PENDING);
      const retried = await refundViaVnpay(paymentId).expect(200);
      expect(retried.body.data).toMatchObject({
        status: PaymentStatus.REFUNDED,
        refundedAmount: packages[0].total,
      });
      expect(fake.requests[1].vnp_RequestId).not.toBe(
        fake.requests[0].vnp_RequestId,
      );

      const twice = await resolveRefund(paymentId, refundId, true).expect(409);
      expect(twice.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    },
  );

  it('should close the payment when the admin confirms an unknown refund went through', async () => {
    const { paymentId, packages } = await placePaidTwoStoreOrder();
    await cancelPackage(packages[0].id);
    fake.state.reply = 'http-500';
    const res = await refundViaVnpay(paymentId).expect(200);
    const refundId = res.body.data.refunds[0].id as string;
    await prisma.refund.update({
      where: { id: refundId },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });

    const done = await resolveRefund(paymentId, refundId, true).expect(200);
    expect(done.body.data).toMatchObject({
      status: PaymentStatus.REFUNDED,
      refundedAmount: packages[0].total,
      outstandingAmount: 0,
    });
  });

  it('should stay REFUND_PENDING when another package is cancelled while waiting for VNPay', async () => {
    const { order, paymentId, packages } = await placePaidTwoStoreOrder();
    await cancelPackage(packages[0].id);
    fake.state.beforeReply = async () => {
      fake.state.beforeReply = undefined;
      await cancelPackage(packages[1].id);
    };

    const res = await refundViaVnpay(paymentId).expect(200);
    expect(res.body.data).toMatchObject({
      status: PaymentStatus.REFUND_PENDING,
      refundableAmount: order.total,
      refundedAmount: packages[0].total,
      outstandingAmount: packages[1].total,
    });
  });

  it('should send a single request when two admins click refund at the same time', async () => {
    const { paymentId, packages } = await placePaidTwoStoreOrder();
    await cancelPackage(packages[0].id);

    const results = await Promise.all([
      refundViaVnpay(paymentId),
      refundViaVnpay(paymentId),
      refundManually(paymentId),
    ]);
    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    expect(results.filter((res) => res.status === 409)).toHaveLength(2);

    const succeeded = await prisma.refund.findMany({
      where: { paymentId, status: RefundStatus.SUCCEEDED },
    });
    expect(succeeded).toHaveLength(1);
    expect(succeeded[0].amount).toBe(packages[0].total);
    expect(fake.requests.length).toBeLessThanOrEqual(1);
  });

  it('should refund a duplicate payment in full while the order is still being fulfilled', async () => {
    const { order, paymentId } = await placePaidTwoStoreOrder();
    // Lần thanh toán cũ (khách đã bấm "Thanh toán lại") về tiền sau khi đơn đã trả xong.
    const duplicate = await prisma.payment.create({
      data: {
        orderId: order.id,
        method: PaymentMethod.VNPAY,
        amount: order.total,
        status: PaymentStatus.FAILED,
      },
    });
    await http()
      .get('/api/payments/vnpay/ipn')
      .query(signedIpn(duplicate.id, order.total, '14888002'))
      .expect(200, { RspCode: '00', Message: 'Confirm Success' });

    const res = await refundViaVnpay(duplicate.id).expect(200);
    expect(res.body.data).toMatchObject({
      status: PaymentStatus.REFUNDED,
      refundedAmount: order.total,
    });
    expect(fake.requests[0].vnp_TransactionType).toBe('02');
    expect(await paymentStatus(paymentId)).toBe(PaymentStatus.PAID);
  });

  it('should reject non-admins, unknown ids and payments that need no refund', async () => {
    const { paymentId, customerToken } = await placePaidTwoStoreOrder();
    const unknownId = '99999999-9999-4999-8999-999999999999';

    await http()
      .post(`/api/admin/payments/${paymentId}/refund/vnpay`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({})
      .expect(403);
    expect((await refundViaVnpay(unknownId).expect(404)).body.error.code).toBe(
      'PAYMENT_NOT_FOUND',
    );
    expect((await refundViaVnpay(paymentId).expect(409)).body.error.code).toBe(
      'INVALID_STATUS_TRANSITION',
    );
    expect(
      (await resolveRefund(paymentId, unknownId, true).expect(404)).body.error
        .code,
    ).toBe('REFUND_NOT_FOUND');
    expect(fake.requests).toHaveLength(0);
  });
});
