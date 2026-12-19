import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { ErrorCode } from '../../common/errors/error-codes';
import { DomainEvent } from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CodProvider } from './cod.provider';
import { PaymentsService } from './payments.service';
import {
  DEV_VNPAY_HASH_SECRET,
  DEV_VNPAY_TMN_CODE,
  formatVnpayDateGmt7,
  normalizeVnpayIp,
  signVnpayParams,
  signVnpayPipeData,
  VnpayProvider,
} from './vnpay.provider';

/** Thứ tự trường của chuỗi ký phản hồi querydr, chép lại từ đặc tả VNPay 2.1.0. */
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
const QUERY_TMN_CODE = 'TESTTMN1';
const QUERY_HASH_SECRET = 'unit-test-only-vnpay-secret-0123456789';
const QUERY_API_URL = 'https://vnpay.test/merchant_webapi/api/transaction';

describe('PaymentsService & VnpayProvider', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let events: DeepMockProxy<EventEmitter2>;
  let config: ConfigService;
  let codProvider: CodProvider;
  let vnpayProvider: VnpayProvider;
  let service: PaymentsService;

  const paymentId = '11111111-1111-4111-8111-111111111111';
  const orderId = '22222222-2222-4222-8222-222222222222';

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    events = mockDeep<EventEmitter2>();
    events.emitAsync.mockResolvedValue([]);
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    prisma.$queryRaw.mockResolvedValue([{ id: orderId }] as never);

    config = new ConfigService({
      NODE_ENV: 'test',
      PAYMENT_EXPIRES_MINUTES: 15,
      VNPAY_TMN_CODE: '',
      VNPAY_HASH_SECRET: '',
      VNPAY_PAYMENT_URL: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
      VNPAY_RETURN_URL: 'http://localhost:3000/checkout/result',
    });

    codProvider = new CodProvider();
    vnpayProvider = new VnpayProvider(config);
    service = new PaymentsService(
      prisma,
      config,
      events,
      codProvider,
      vnpayProvider,
    );
  });

  describe('VnpayProvider helpers', () => {
    it('should format dates in Asia/Ho_Chi_Minh (GMT+7)', () => {
      const utc = new Date('2026-12-08T17:30:05.000Z');
      expect(formatVnpayDateGmt7(utc)).toBe('20261209003005');
    });

    /** Production thiếu cấu hình VNPay thì phải chết lúc khởi động, không dùng khóa dev. */
    it('should refuse to start in production without VNPay credentials', () => {
      expect(
        () =>
          new VnpayProvider(
            new ConfigService({
              NODE_ENV: 'production',
              VNPAY_RETURN_URL: 'https://shop.example.com/checkout/result',
            }),
          ),
      ).toThrow(/VNPAY_TMN_CODE and VNPAY_HASH_SECRET/);
    });

    it('should refuse to start in production without a return URL', () => {
      expect(
        () =>
          new VnpayProvider(
            new ConfigService({
              NODE_ENV: 'production',
              VNPAY_TMN_CODE: 'LIVECODE',
              VNPAY_HASH_SECRET: 'live-secret-at-least-32-characters-long',
            }),
          ),
      ).toThrow(/VNPAY_RETURN_URL/);
    });

    it('should normalize IPv6/IPv4-mapped addresses to IPv4', () => {
      expect(normalizeVnpayIp('::1')).toBe('127.0.0.1');
      expect(normalizeVnpayIp('::ffff:192.168.1.5')).toBe('192.168.1.5');
      expect(normalizeVnpayIp('10.0.0.1')).toBe('10.0.0.1');
      expect(normalizeVnpayIp(undefined)).toBe('127.0.0.1');
    });

    it('should fail in production when VNPAY credentials are missing', () => {
      const prodConfig = new ConfigService({
        NODE_ENV: 'production',
        VNPAY_TMN_CODE: '',
        VNPAY_HASH_SECRET: '',
      });
      expect(() => new VnpayProvider(prodConfig)).toThrow();
    });

    it('should generate and verify valid HMAC-SHA512 signed payment URL', () => {
      const createdAt = new Date('2026-12-08T08:00:00.000Z');
      const expiresAt = new Date('2026-12-08T08:15:00.000Z');
      const url = vnpayProvider.createPaymentUrl({
        paymentId,
        orderId,
        orderCode: 'ORD-20261208-ABC123',
        amount: 330000,
        clientIp: '::ffff:127.0.0.1',
        createdAt,
        expiresAt,
      });

      const parsed = new URL(url);
      const queryObj: Record<string, string> = {};
      parsed.searchParams.forEach((v, k) => {
        queryObj[k] = v;
      });

      expect(queryObj.vnp_TmnCode).toBe(DEV_VNPAY_TMN_CODE);
      expect(queryObj.vnp_Amount).toBe('33000000');
      expect(queryObj.vnp_IpAddr).toBe('127.0.0.1');
      expect(queryObj.vnp_CreateDate).toBe('20261208150000');
      expect(queryObj.vnp_ExpireDate).toBe('20261208151500');
      expect(vnpayProvider.verifyCallback(queryObj).valid).toBe(true);
    });
  });

  describe('createInitialPayment', () => {
    it('should create PENDING payment and return null URL for COD', async () => {
      prisma.payment.create.mockResolvedValue({
        id: paymentId,
        orderId,
        method: PaymentMethod.COD,
        amount: 330000,
        status: PaymentStatus.PENDING,
        providerTxnId: null,
        expiresAt: null,
        paidAt: null,
        createdAt: new Date(),
      } as never);

      const res = await service.createInitialPayment(prisma, {
        orderId,
        orderCode: 'ORD-20261208-ABC123',
        amount: 330000,
        method: PaymentMethod.COD,
        clientIp: '127.0.0.1',
      });

      expect(res.payment.status).toBe(PaymentStatus.PENDING);
      expect(res.paymentUrl).toBeNull();
    });

    it('should create PENDING payment with expiresAt and signed paymentUrl for VNPAY', async () => {
      prisma.payment.create.mockImplementation((({ data }: any) => ({
        id: paymentId,
        orderId: data.orderId,
        method: data.method,
        amount: data.amount,
        status: data.status,
        providerTxnId: null,
        expiresAt: data.expiresAt,
        paidAt: null,
        createdAt: new Date(),
      })) as never);

      const res = await service.createInitialPayment(prisma, {
        orderId,
        orderCode: 'ORD-20261208-ABC123',
        amount: 330000,
        method: PaymentMethod.VNPAY,
        clientIp: '::1',
      });

      expect(res.payment.expiresAt).toBeInstanceOf(Date);
      expect(res.paymentUrl).toContain('https://sandbox.vnpayment.vn');
      // querydr gửi lại vnp_CreateDate của URL, lấy từ createdAt của payment.
      const createdAt = (
        prisma.payment.create.mock.calls[0][0] as { data: { createdAt: Date } }
      ).data.createdAt;
      expect(createdAt).toBeInstanceOf(Date);
      expect(res.paymentUrl).toContain(
        `vnp_CreateDate=${formatVnpayDateGmt7(createdAt)}`,
      );
    });
  });

  describe('getOrderPayment', () => {
    it('should return latest payment when order belongs to user', async () => {
      const payment = {
        id: paymentId,
        orderId,
        method: PaymentMethod.VNPAY,
        amount: 330000,
        status: PaymentStatus.PENDING,
        providerTxnId: null,
        expiresAt: new Date(),
        paidAt: null,
        createdAt: new Date(),
      };
      prisma.order.findFirst.mockResolvedValue({
        id: orderId,
        payments: [payment],
      } as never);

      const res = await service.getOrderPayment('user-1', orderId);
      expect(res.id).toBe(paymentId);
    });

    it('should throw 404 ORDER_NOT_FOUND for foreign or missing order', async () => {
      prisma.order.findFirst.mockResolvedValue(null);

      await expect(
        service.getOrderPayment('user-2', orderId),
      ).rejects.toMatchObject({
        code: ErrorCode.ORDER_NOT_FOUND,
        status: 404,
      });
    });
  });

  describe('retryPayment', () => {
    it('should mark previous PENDING payment FAILED and create a new PENDING payment', async () => {
      const future = new Date(Date.now() + 10 * 60_000);
      prisma.order.findFirst.mockResolvedValue({
        id: orderId,
        code: 'ORD-20261208-ABC123',
        status: OrderStatus.PENDING_PAYMENT,
        paymentMethod: PaymentMethod.VNPAY,
        total: 330000,
        payments: [
          { id: paymentId, status: PaymentStatus.PENDING, expiresAt: future },
        ],
      } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });
      prisma.payment.create.mockResolvedValue({
        id: '33333333-3333-4333-8333-333333333333',
        orderId,
        method: PaymentMethod.VNPAY,
        amount: 330000,
        status: PaymentStatus.PENDING,
        providerTxnId: null,
        expiresAt: future,
        paidAt: null,
        createdAt: new Date(),
      } as never);

      const res = await service.retryPayment('user-1', orderId, '127.0.0.1');

      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      });
      expect(res.payment.id).toBe('33333333-3333-4333-8333-333333333333');
      expect(res.paymentUrl).toContain('vnp_SecureHash=');
    });

    it('should reject retry when already paid or expired or COD', async () => {
      prisma.order.findFirst.mockResolvedValueOnce({
        id: orderId,
        paymentMethod: PaymentMethod.COD,
        payments: [],
      } as never);
      await expect(
        service.retryPayment('user-1', orderId, '127.0.0.1'),
      ).rejects.toMatchObject({
        code: ErrorCode.PAYMENT_METHOD_NOT_ONLINE,
        status: 409,
      });

      prisma.order.findFirst.mockResolvedValueOnce({
        id: orderId,
        paymentMethod: PaymentMethod.VNPAY,
        status: OrderStatus.PROCESSING,
        payments: [
          { id: paymentId, status: PaymentStatus.PAID, expiresAt: null },
        ],
      } as never);
      await expect(
        service.retryPayment('user-1', orderId, '127.0.0.1'),
      ).rejects.toMatchObject({
        code: ErrorCode.ORDER_ALREADY_PAID,
        status: 409,
      });

      prisma.order.findFirst.mockResolvedValueOnce({
        id: orderId,
        paymentMethod: PaymentMethod.VNPAY,
        status: OrderStatus.PENDING_PAYMENT,
        payments: [
          {
            id: paymentId,
            status: PaymentStatus.PENDING,
            expiresAt: new Date(Date.now() - 1000),
          },
        ],
      } as never);
      await expect(
        service.retryPayment('user-1', orderId, '127.0.0.1'),
      ).rejects.toMatchObject({
        code: ErrorCode.PAYMENT_EXPIRED,
        status: 409,
      });
    });
  });

  describe('handleVnpayIpn & verifyVnpayReturn', () => {
    const buildSignedQuery = (overrides: Record<string, string> = {}) => {
      const base: Record<string, string> = {
        vnp_TmnCode: DEV_VNPAY_TMN_CODE,
        vnp_Amount: '33000000',
        vnp_TxnRef: paymentId,
        vnp_ResponseCode: '00',
        vnp_TransactionStatus: '00',
        vnp_TransactionNo: '14000001',
        ...overrides,
      };
      return {
        ...base,
        vnp_SecureHash: signVnpayParams(base, DEV_VNPAY_HASH_SECRET),
      };
    };

    it('should return RspCode 97 when signature is invalid', async () => {
      const res = await service.handleVnpayIpn({
        vnp_TxnRef: paymentId,
        vnp_Amount: '33000000',
        vnp_ResponseCode: '00',
        vnp_SecureHash: 'deadbeef',
      });
      expect(res).toEqual({ RspCode: '97', Message: 'Invalid Checksum' });
    });

    it('should return RspCode 04 when amount mismatches', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 500000,
          status: PaymentStatus.PENDING,
          order: { code: 'ORD-1', customerId: 'user-1' },
        } as never);

      const res = await service.handleVnpayIpn(buildSignedQuery());
      expect(res).toEqual({ RspCode: '04', Message: 'Invalid amount' });
    });

    /** Doc 03 mục 6.10: payment đã PAID thì IPN gửi lại phải trả thành công. */
    it('should return RspCode 00 idempotently when payment is already PAID', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PAID,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PROCESSING,
            payments: [{ id: paymentId, status: PaymentStatus.PAID }],
          },
        } as never);

      const res = await service.handleVnpayIpn(buildSignedQuery());
      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(events.emitAsync).not.toHaveBeenCalled();
    });

    it('should re-emit PAYMENT_SUCCEEDED when a PAID order is still stuck at PENDING_PAYMENT', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PAID,
          paidAt: new Date(Date.now() - 5 * 60_000),
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PENDING_PAYMENT,
            payments: [{ id: paymentId, status: PaymentStatus.PAID }],
          },
        } as never);

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_SUCCEEDED,
        expect.objectContaining({ paymentId, orderId }),
      );
    });

    it('should not re-emit for a payment confirmed moments ago (parallel IPNs)', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PAID,
          paidAt: new Date(),
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PENDING_PAYMENT,
            payments: [{ id: paymentId, status: PaymentStatus.PAID }],
          },
        } as never);

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(events.emitAsync).not.toHaveBeenCalled();
    });

    it('should close a leftover PENDING retry when a late IPN is recorded as PAID', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.FAILED,
          paidAt: null,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PENDING_PAYMENT,
            payments: [
              { id: paymentId, status: PaymentStatus.FAILED },
              { id: 'retry-payment', status: PaymentStatus.PENDING },
            ],
          },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      // Không để đơn vừa có payment PAID vừa còn link thanh toán PENDING.
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['retry-payment'] },
          status: PaymentStatus.PENDING,
        },
        data: { status: PaymentStatus.FAILED },
      });
    });

    it('should record a late successful IPN as PAID while the order is still awaiting payment', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.EXPIRED,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PENDING_PAYMENT,
            payments: [{ id: paymentId, status: PaymentStatus.EXPIRED }],
          },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: paymentId, status: PaymentStatus.EXPIRED },
          data: expect.objectContaining({
            status: PaymentStatus.PAID,
            providerTxnId: '14000001',
          }),
        }),
      );
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_SUCCEEDED,
        expect.objectContaining({ paymentId, amount: 330000 }),
      );
    });

    it('should flag REFUND_PENDING when money arrives after the order was cancelled', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.EXPIRED,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.CANCELLED,
            payments: [{ id: paymentId, status: PaymentStatus.EXPIRED }],
          },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: PaymentStatus.REFUND_PENDING,
            providerTxnId: '14000001',
          }),
        }),
      );
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_FAILED,
        expect.objectContaining({ paymentId }),
      );
    });

    it('should flag REFUND_PENDING when the order was already paid by another transaction', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.FAILED,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PENDING_PAYMENT,
            payments: [
              { id: paymentId, status: PaymentStatus.FAILED },
              { id: 'other-payment', status: PaymentStatus.PAID },
            ],
          },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: PaymentStatus.REFUND_PENDING,
          }),
        }),
      );
    });

    it('should keep RspCode 02 when a failed IPN arrives for a closed payment', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.EXPIRED,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.CANCELLED,
            payments: [{ id: paymentId, status: PaymentStatus.EXPIRED }],
          },
        } as never);

      const res = await service.handleVnpayIpn(
        buildSignedQuery({
          vnp_ResponseCode: '24',
          vnp_TransactionStatus: '02',
        }),
      );

      expect(res).toEqual({
        RspCode: '02',
        Message: 'Order already confirmed',
      });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    });

    /** Listener lỗi không được biến IPN thành 99: tiền đã ghi nhận xong. */
    it('should still return RspCode 00 when an event listener throws', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PENDING,
          order: {
            code: 'ORD-1',
            customerId: 'user-1',
            status: OrderStatus.PENDING_PAYMENT,
            payments: [{ id: paymentId, status: PaymentStatus.PENDING }],
          },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });
      events.emitAsync.mockRejectedValueOnce(new Error('listener down'));

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
    });

    it('should transition PENDING -> PAID and emit PAYMENT_SUCCEEDED on valid IPN', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PENDING,
          order: { code: 'ORD-1', customerId: 'user-1' },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: paymentId, status: PaymentStatus.PENDING },
          data: expect.objectContaining({
            status: PaymentStatus.PAID,
            providerTxnId: '14000001',
          }),
        }),
      );
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_SUCCEEDED,
        expect.objectContaining({
          paymentId,
          orderId,
          orderCode: 'ORD-1',
          customerId: 'user-1',
          amount: 330000,
        }),
      );
    });

    it('should return RspCode 02 and NOT emit event when IPN updateMany races (count 0)', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PENDING,
          order: { code: 'ORD-1', customerId: 'user-1' },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      const res = await service.handleVnpayIpn(buildSignedQuery());

      expect(res).toEqual({
        RspCode: '02',
        Message: 'Order already confirmed',
      });
      expect(events.emitAsync).not.toHaveBeenCalled();
    });

    it('should transition PENDING -> FAILED and emit PAYMENT_FAILED when response code != 00', async () => {
      prisma.payment.findUnique
        .mockResolvedValueOnce({ id: paymentId, orderId } as never)
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          amount: 330000,
          status: PaymentStatus.PENDING,
          order: { code: 'ORD-1', customerId: 'user-1' },
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.handleVnpayIpn(
        buildSignedQuery({
          vnp_ResponseCode: '24',
          vnp_TransactionStatus: '02',
        }),
      );

      expect(res).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_FAILED,
        expect.objectContaining({ paymentId, orderId }),
      );
    });

    it('should verify return URL without mutating database', async () => {
      prisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        orderId,
        order: { code: 'ORD-1' },
      } as never);

      const res = await service.verifyVnpayReturn(buildSignedQuery());
      expect(res).toEqual({
        orderId,
        orderCode: 'ORD-1',
        success: true,
        message: null,
      });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();

      await expect(
        service.verifyVnpayReturn({ vnp_SecureHash: 'bad' }),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_SIGNATURE,
        status: 400,
      });
    });
  });

  describe('expirePendingPayments', () => {
    it('should expire overdue PENDING_PAYMENT orders and emit PAYMENT_EXPIRED', async () => {
      const past = new Date(Date.now() - 60_000);
      prisma.order.findMany.mockResolvedValue([{ id: orderId }] as never);
      prisma.order.findUnique.mockResolvedValue({
        id: orderId,
        code: 'ORD-1',
        customerId: 'user-1',
        status: OrderStatus.PENDING_PAYMENT,
        payments: [
          { id: paymentId, status: PaymentStatus.PENDING, expiresAt: past },
        ],
      } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const count = await service.expirePendingPayments(new Date());

      expect(count).toBe(1);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.EXPIRED },
      });
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_EXPIRED,
        {
          paymentId,
          orderId,
          orderCode: 'ORD-1',
          customerId: 'user-1',
        },
      );
    });

    it('should emit PAYMENT_EXPIRED once for overdue order whose latest payment is FAILED and skip if already PAID', async () => {
      const past = new Date(Date.now() - 60_000);
      prisma.order.findMany.mockResolvedValue([
        { id: orderId },
        { id: '44444444-4444-4444-8444-444444444444' },
      ] as never);
      prisma.order.findUnique
        .mockResolvedValueOnce({
          id: orderId,
          code: 'ORD-1',
          customerId: 'user-1',
          status: OrderStatus.PENDING_PAYMENT,
          payments: [
            { id: paymentId, status: PaymentStatus.FAILED, expiresAt: past },
          ],
        } as never)
        .mockResolvedValueOnce({
          id: '44444444-4444-4444-8444-444444444444',
          code: 'ORD-2',
          customerId: 'user-1',
          status: OrderStatus.PENDING_PAYMENT,
          payments: [
            { id: paymentId, status: PaymentStatus.PAID, expiresAt: past },
          ],
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      const count = await service.expirePendingPayments(new Date());

      expect(count).toBe(1);
      expect(events.emitAsync).toHaveBeenCalledTimes(1);
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_EXPIRED,
        expect.objectContaining({ orderId }),
      );
    });

    /**
     * Lần chạy trước đã đánh dấu EXPIRED nhưng listener lỗi nên đơn còn
     * PENDING_PAYMENT: lần sau phải phát lại event để đơn được hủy và hoàn kho.
     */
    it('should re-emit PAYMENT_EXPIRED when the payment is already EXPIRED but the order is still pending', async () => {
      const past = new Date(Date.now() - 60_000);
      prisma.order.findMany.mockResolvedValue([{ id: orderId }] as never);
      prisma.order.findUnique.mockResolvedValue({
        id: orderId,
        code: 'ORD-1',
        customerId: 'user-1',
        status: OrderStatus.PENDING_PAYMENT,
        payments: [
          { id: paymentId, status: PaymentStatus.EXPIRED, expiresAt: past },
        ],
      } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      const count = await service.expirePendingPayments(new Date());

      expect(count).toBe(1);
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_EXPIRED,
        expect.objectContaining({ orderId, paymentId }),
      );
    });

    it('should keep expiring the next orders when one listener throws', async () => {
      const past = new Date(Date.now() - 60_000);
      const secondOrderId = '44444444-4444-4444-8444-444444444444';
      prisma.order.findMany.mockResolvedValue([
        { id: orderId },
        { id: secondOrderId },
      ] as never);
      prisma.order.findUnique
        .mockResolvedValueOnce({
          id: orderId,
          code: 'ORD-1',
          customerId: 'user-1',
          status: OrderStatus.PENDING_PAYMENT,
          payments: [
            { id: paymentId, status: PaymentStatus.PENDING, expiresAt: past },
          ],
        } as never)
        .mockResolvedValueOnce({
          id: secondOrderId,
          code: 'ORD-2',
          customerId: 'user-2',
          status: OrderStatus.PENDING_PAYMENT,
          payments: [
            { id: paymentId, status: PaymentStatus.PENDING, expiresAt: past },
          ],
        } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });
      events.emitAsync.mockRejectedValueOnce(new Error('listener down'));

      const count = await service.expirePendingPayments(new Date());

      expect(count).toBe(2);
      expect(events.emitAsync).toHaveBeenCalledTimes(2);
    });
  });

  describe('reconcilePaidOrders', () => {
    it('should re-emit PAYMENT_SUCCEEDED for orders paid but stuck at PENDING_PAYMENT', async () => {
      prisma.order.findMany.mockResolvedValue([
        {
          id: orderId,
          code: 'ORD-1',
          customerId: 'user-1',
          payments: [{ id: paymentId, amount: 330000 }],
        },
      ] as never);

      const healed = await service.reconcilePaidOrders();

      expect(healed).toBe(1);
      // Chỉ quét đơn đã quá thời gian ân hạn, không bắt các IPN vừa xử lý.
      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: OrderStatus.PENDING_PAYMENT,
            payments: {
              some: expect.objectContaining({ status: PaymentStatus.PAID }),
            },
          }),
        }),
      );
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_SUCCEEDED,
        {
          paymentId,
          orderId,
          orderCode: 'ORD-1',
          customerId: 'user-1',
          amount: 330000,
        },
      );
    });

    it('should do nothing when no order is stuck', async () => {
      prisma.order.findMany.mockResolvedValue([] as never);

      await expect(service.reconcilePaidOrders()).resolves.toBe(0);
      expect(events.emitAsync).not.toHaveBeenCalled();
    });
  });

  describe('querydr (đối soát khi IPN chưa tới)', () => {
    let queryProvider: VnpayProvider;
    let queryService: PaymentsService;
    let fetchMock: jest.SpiedFunction<typeof fetch>;
    const createdAt = new Date('2026-12-16T03:00:00.000Z');

    const signedQueryResponse = (overrides: Record<string, string> = {}) => {
      const base: Record<string, string> = {
        vnp_ResponseId: 'resp-1',
        vnp_Command: 'querydr',
        vnp_ResponseCode: '00',
        vnp_Message: 'QueryDR Success',
        vnp_TmnCode: QUERY_TMN_CODE,
        vnp_TxnRef: paymentId,
        vnp_Amount: '33000000',
        vnp_BankCode: 'NCB',
        vnp_PayDate: '20261216100500',
        vnp_TransactionNo: '14000001',
        vnp_TransactionType: '01',
        vnp_TransactionStatus: '00',
        vnp_OrderInfo: 'Truy van giao dich',
        vnp_PromotionCode: '',
        vnp_PromotionAmount: '',
        ...overrides,
      };
      return {
        ...base,
        vnp_SecureHash: signVnpayPipeData(
          QUERYDR_RESPONSE_FIELDS.map((key) => base[key]),
          QUERY_HASH_SECRET,
        ),
      };
    };

    const respondWith = (body: unknown, status = 200) =>
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    /** Payment VNPay còn PENDING, dạng select của syncVnpayPayment. */
    const pendingRef = {
      id: paymentId,
      orderId,
      method: PaymentMethod.VNPAY,
      status: PaymentStatus.PENDING,
      createdAt,
    };
    /** Payment trong transaction ghi nhận, dạng select của settleVnpayPayment. */
    const pendingInTx = {
      id: paymentId,
      orderId,
      amount: 330000,
      status: PaymentStatus.PENDING,
      paidAt: null,
      order: {
        code: 'ORD-1',
        customerId: 'user-1',
        status: OrderStatus.PENDING_PAYMENT,
        payments: [{ id: paymentId, status: PaymentStatus.PENDING }],
      },
    };

    beforeEach(() => {
      queryProvider = new VnpayProvider(
        new ConfigService({
          NODE_ENV: 'test',
          VNPAY_TMN_CODE: QUERY_TMN_CODE,
          VNPAY_HASH_SECRET: QUERY_HASH_SECRET,
          VNPAY_API_URL: QUERY_API_URL,
        }),
      );
      queryService = new PaymentsService(
        prisma,
        config,
        events,
        codProvider,
        queryProvider,
      );
      fetchMock = jest.spyOn(global, 'fetch');
    });

    afterEach(() => {
      fetchMock.mockRestore();
    });

    it('should stay disabled without real VNPay credentials', async () => {
      expect(vnpayProvider.isApiEnabled()).toBe(false);
      await expect(
        vnpayProvider.queryTransaction({
          paymentId,
          transactionDate: createdAt,
        }),
      ).resolves.toEqual({ kind: 'disabled' });
      await expect(service.syncVnpayPayment(paymentId)).resolves.toBe(
        'unchanged',
      );
      expect(fetchMock).not.toHaveBeenCalled();
      expect(prisma.payment.findUnique).not.toHaveBeenCalled();
    });

    it('should send a signed querydr request with the payment create date', async () => {
      respondWith(signedQueryResponse());

      const result = await queryProvider.queryTransaction({
        paymentId,
        transactionDate: createdAt,
      });

      expect(result).toMatchObject({
        kind: 'found',
        transactionStatus: '00',
        amount: 33000000,
        transactionNo: '14000001',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(QUERY_API_URL);
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body)) as Record<string, string>;
      expect(body).toMatchObject({
        vnp_Version: '2.1.0',
        vnp_Command: 'querydr',
        vnp_TmnCode: QUERY_TMN_CODE,
        vnp_TxnRef: paymentId,
        vnp_TransactionDate: formatVnpayDateGmt7(createdAt),
        vnp_IpAddr: '127.0.0.1',
      });
      expect(body.vnp_RequestId).toMatch(/^[0-9a-f]{32}$/);
      expect(body.vnp_SecureHash).toBe(
        signVnpayPipeData(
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
          QUERY_HASH_SECRET,
        ),
      );
    });

    it('should reject a querydr response with a bad signature', async () => {
      respondWith({
        ...signedQueryResponse(),
        vnp_TransactionStatus: '00',
        vnp_Amount: '1',
      });

      const result = await queryProvider.queryTransaction({
        paymentId,
        transactionDate: createdAt,
      });

      expect(result.kind).toBe('error');
    });

    it('should report not_found, VNPay error codes, HTTP and network failures', async () => {
      const query = () =>
        queryProvider.queryTransaction({
          paymentId,
          transactionDate: createdAt,
        });

      respondWith(signedQueryResponse({ vnp_ResponseCode: '91' }));
      await expect(query()).resolves.toEqual({ kind: 'not_found' });

      respondWith(signedQueryResponse({ vnp_ResponseCode: '97' }));
      await expect(query()).resolves.toMatchObject({ kind: 'error' });

      respondWith(signedQueryResponse({ vnp_TxnRef: orderId }));
      await expect(query()).resolves.toMatchObject({ kind: 'error' });

      respondWith({ message: 'Internal error' }, 500);
      await expect(query()).resolves.toEqual({
        kind: 'error',
        reason: 'HTTP 500',
      });

      fetchMock.mockRejectedValue(new Error('timeout'));
      await expect(query()).resolves.toEqual({
        kind: 'error',
        reason: 'timeout',
      });
    });

    it('should record PAID from querydr when the customer returns before the IPN', async () => {
      respondWith(signedQueryResponse());
      prisma.payment.findUnique
        .mockResolvedValueOnce({
          id: paymentId,
          orderId,
          status: PaymentStatus.PENDING,
          order: { code: 'ORD-1' },
        } as never)
        .mockResolvedValueOnce(pendingRef as never)
        .mockResolvedValueOnce(pendingInTx as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const vnpayReturn: Record<string, string> = {
        vnp_TmnCode: QUERY_TMN_CODE,
        vnp_Amount: '33000000',
        vnp_TxnRef: paymentId,
        vnp_ResponseCode: '00',
        vnp_TransactionStatus: '00',
        vnp_TransactionNo: '14000001',
      };
      const res = await queryService.verifyVnpayReturn({
        ...vnpayReturn,
        vnp_SecureHash: signVnpayParams(vnpayReturn, QUERY_HASH_SECRET),
      });

      expect(res).toEqual({
        orderId,
        orderCode: 'ORD-1',
        success: true,
        message: null,
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: paymentId, status: PaymentStatus.PENDING },
          data: expect.objectContaining({
            status: PaymentStatus.PAID,
            providerTxnId: '14000001',
          }),
        }),
      );
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_SUCCEEDED,
        expect.objectContaining({ paymentId, orderId, amount: 330000 }),
      );
    });

    it('should not query VNPay again when the return arrives after the IPN', async () => {
      prisma.payment.findUnique.mockResolvedValueOnce({
        id: paymentId,
        orderId,
        status: PaymentStatus.PAID,
        order: { code: 'ORD-1' },
      } as never);

      const vnpayReturn: Record<string, string> = {
        vnp_Amount: '33000000',
        vnp_TxnRef: paymentId,
        vnp_ResponseCode: '00',
      };
      await queryService.verifyVnpayReturn({
        ...vnpayReturn,
        vnp_SecureHash: signVnpayParams(vnpayReturn, QUERY_HASH_SECRET),
      });

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('should record FAILED for status 02 and keep pending statuses untouched', async () => {
      respondWith(signedQueryResponse({ vnp_TransactionStatus: '02' }));
      prisma.payment.findUnique
        .mockResolvedValueOnce(pendingRef as never)
        .mockResolvedValueOnce(pendingInTx as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      await expect(queryService.syncVnpayPayment(paymentId)).resolves.toBe(
        'failed',
      );
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: PaymentStatus.FAILED }),
        }),
      );
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_FAILED,
        expect.objectContaining({ reason: 'Trạng thái giao dịch VNPay 02' }),
      );

      prisma.payment.updateMany.mockClear();
      for (const status of ['01', '04', '07']) {
        respondWith(signedQueryResponse({ vnp_TransactionStatus: status }));
        prisma.payment.findUnique.mockResolvedValueOnce(pendingRef as never);
        await expect(queryService.syncVnpayPayment(paymentId)).resolves.toBe(
          'unchanged',
        );
      }
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    });

    it('should ignore a querydr success whose amount does not match', async () => {
      respondWith(signedQueryResponse({ vnp_Amount: '100' }));
      prisma.payment.findUnique
        .mockResolvedValueOnce(pendingRef as never)
        .mockResolvedValueOnce(pendingInTx as never);

      await expect(queryService.syncVnpayPayment(paymentId)).resolves.toBe(
        'unchanged',
      );
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(events.emitAsync).not.toHaveBeenCalled();
    });

    it('should record PAID instead of cancelling an overdue order VNPay says is paid', async () => {
      respondWith(signedQueryResponse());
      prisma.order.findMany.mockResolvedValue([{ id: orderId }] as never);
      prisma.payment.findMany.mockResolvedValue([{ id: paymentId }] as never);
      prisma.payment.findUnique
        .mockResolvedValueOnce(pendingRef as never)
        .mockResolvedValueOnce(pendingInTx as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const count = await queryService.expirePendingPayments(new Date());

      expect(count).toBe(0);
      expect(prisma.payment.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: PaymentStatus.PAID }),
        }),
      );
      expect(prisma.order.findUnique).not.toHaveBeenCalled();
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_SUCCEEDED,
        expect.anything(),
      );
      expect(events.emitAsync).not.toHaveBeenCalledWith(
        DomainEvent.PAYMENT_EXPIRED,
        expect.anything(),
      );
    });

    it('should still expire the order when VNPay has no such transaction', async () => {
      const past = new Date(Date.now() - 60_000);
      respondWith(signedQueryResponse({ vnp_ResponseCode: '91' }));
      prisma.order.findMany.mockResolvedValue([{ id: orderId }] as never);
      prisma.payment.findMany.mockResolvedValue([{ id: paymentId }] as never);
      prisma.payment.findUnique.mockResolvedValueOnce(pendingRef as never);
      prisma.order.findUnique.mockResolvedValue({
        id: orderId,
        code: 'ORD-1',
        customerId: 'user-1',
        status: OrderStatus.PENDING_PAYMENT,
        payments: [
          { id: paymentId, status: PaymentStatus.PENDING, expiresAt: past },
        ],
      } as never);
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });

      const count = await queryService.expirePendingPayments(new Date());

      expect(count).toBe(1);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.EXPIRED },
      });
      expect(events.emitAsync).toHaveBeenCalledWith(
        DomainEvent.PAYMENT_EXPIRED,
        expect.objectContaining({ orderId }),
      );
    });
  });
});
