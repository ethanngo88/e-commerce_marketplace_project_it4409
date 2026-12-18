import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import {
  OrderStatus,
  PaymentMethod,
  SellerOrderStatus,
  VoucherScope,
} from '../src/generated/prisma/client';
import { PaymentsService } from '../src/modules/payments/payments.service';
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

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Vouchers API Real-DB Integration (e2e)', () => {
  jest.setTimeout(60_000);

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

  const http = () => request(app.getHttpServer());

  async function newCustomer(email: string) {
    const user = await createTestUser(prisma, {
      email,
      fullName: 'Khách Voucher',
      roles: [Role.CUSTOMER],
    });
    const address = await createTestAddress(prisma, user.id);
    const token = await signAccessToken(jwt, user, [Role.CUSTOMER]);
    return { user, address, token };
  }

  async function seedScenario() {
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
      stock: 20,
      sku: 'AT-01',
    });
    const product2 = await createTestProduct(prisma, {
      storeId: seller2.store.id,
      categoryId: category.id,
      name: 'Quần jean nam',
      slug: 'quan-jean-nam',
      price: 250000,
      stock: 20,
      sku: 'QJ-01',
    });
    const admin = await createTestUser(prisma, {
      email: 'admin@test.local',
      fullName: 'Quản trị',
      roles: [Role.ADMIN],
    });
    const sellerRoles = [Role.CUSTOMER, Role.SELLER];

    return {
      seller1,
      seller2,
      variant1: product1.variants[0],
      variant2: product2.variants[0],
      customer: await newCustomer('customer@test.local'),
      adminToken: await signAccessToken(jwt, admin, [Role.ADMIN]),
      seller1Token: await signAccessToken(jwt, seller1.user, sellerRoles),
      seller2Token: await signAccessToken(jwt, seller2.user, sellerRoles),
    };
  }

  const period = (startOffsetMs = -DAY_MS, endOffsetMs = 30 * DAY_MS) => ({
    startsAt: new Date(Date.now() + startOffsetMs).toISOString(),
    endsAt: new Date(Date.now() + endOffsetMs).toISOString(),
  });

  async function createVoucher(
    token: string,
    path: '/api/admin/vouchers' | '/api/seller/vouchers',
    body: Record<string, unknown>,
  ) {
    const res = await http()
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...period(), ...body })
      .expect(201);
    return res.body.data as { id: string; code: string };
  }

  /** Thêm các variant vào giỏ, trả về id các mục trong giỏ. */
  async function fillCart(token: string, variantIds: string[]) {
    let cartItemIds: string[] = [];
    for (const variantId of variantIds) {
      const res = await http()
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${token}`)
        .send({ variantId, quantity: 1 })
        .expect(201);
      cartItemIds = res.body.data.groups.flatMap(
        (g: { items: Array<{ id: string }> }) => g.items.map((i) => i.id),
      );
    }
    return cartItemIds;
  }

  function placeOrder(
    customer: { token: string; address: { id: string } },
    cartItemIds: string[],
    voucherCodes: string[],
    paymentMethod: PaymentMethod = PaymentMethod.COD,
  ) {
    return http()
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({
        cartItemIds,
        addressId: customer.address.id,
        paymentMethod,
        voucherCodes,
      });
  }

  async function usedCount(code: string) {
    const v = await prisma.voucher.findUniqueOrThrow({ where: { code } });
    return v.usedCount;
  }

  describe('management', () => {
    it('lets a seller manage only its own shop vouchers and keeps codes unique across the platform', async () => {
      const ctx = await seedScenario();

      const created = await createVoucher(
        ctx.seller1Token,
        '/api/seller/vouchers',
        {
          code: ' shopan50 ',
          name: 'Shop An giảm 50K',
          discountType: 'FIXED_AMOUNT',
          discountValue: 50000,
          minOrderValue: 100000,
          usageLimit: 10,
        },
      );
      expect(created.code).toBe('SHOPAN50');

      const list = await http()
        .get('/api/seller/vouchers')
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({
        code: 'SHOPAN50',
        scope: 'SHOP',
        store: { id: ctx.seller1.store.id },
        state: 'ONGOING',
        usedCount: 0,
      });

      // Seller khác không thấy và không sửa được.
      const otherList = await http()
        .get('/api/seller/vouchers')
        .set('Authorization', `Bearer ${ctx.seller2Token}`)
        .expect(200);
      expect(otherList.body.data).toHaveLength(0);
      await http()
        .patch(`/api/seller/vouchers/${created.id}`)
        .set('Authorization', `Bearer ${ctx.seller2Token}`)
        .send({ name: 'Chiếm mã' })
        .expect(404);

      // Mã trùng bị từ chối, kể cả khi Admin tạo mã của sàn.
      const dup = await http()
        .post('/api/admin/vouchers')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...period(),
          code: 'shopan50',
          name: 'Trùng',
          discountType: 'FREE_SHIPPING',
        })
        .expect(409);
      expect(dup.body.error.code).toBe('VOUCHER_CODE_TAKEN');

      // Khách không vào được trang quản lý.
      await http()
        .get('/api/admin/vouchers')
        .set('Authorization', `Bearer ${ctx.customer.token}`)
        .expect(403);
      await http()
        .get('/api/seller/vouchers')
        .set('Authorization', `Bearer ${ctx.customer.token}`)
        .expect(403);
    });

    it('validates discount terms and the active period', async () => {
      const ctx = await seedScenario();
      const post = (body: Record<string, unknown>) =>
        http()
          .post('/api/admin/vouchers')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...period(), code: 'SAITERMS', name: 'Thử', ...body })
          .expect(400);

      const percent = await post({
        discountType: 'PERCENTAGE',
        discountValue: 150,
      });
      expect(percent.body.error.code).toBe('VALIDATION_ERROR');
      expect(percent.body.error.message).toContain('1 đến 100');

      const fixed = await post({ discountType: 'FIXED_AMOUNT' });
      expect(fixed.body.error.message).toContain('1.000đ');

      const backwards = await post({
        discountType: 'FREE_SHIPPING',
        startsAt: new Date(Date.now() + DAY_MS).toISOString(),
        endsAt: new Date().toISOString(),
      });
      expect(backwards.body.error.message).toContain('sau thời điểm bắt đầu');

      const badCode = await post({ code: 'AB', discountType: 'FREE_SHIPPING' });
      expect(badCode.body.error.code).toBe('VALIDATION_ERROR');

      // FIXED_AMOUNT bỏ mức giảm tối đa, FREE_SHIPPING luôn có discountValue = 0.
      const fs = await createVoucher(ctx.adminToken, '/api/admin/vouchers', {
        code: 'FREESHIP',
        name: 'Miễn phí ship',
        discountType: 'FREE_SHIPPING',
        discountValue: 30000,
        maxDiscount: 20000,
      });
      const stored = await prisma.voucher.findUniqueOrThrow({
        where: { id: fs.id },
      });
      expect(stored).toMatchObject({ discountValue: 0, maxDiscount: 20000 });
    });

    it('filters vouchers by state', async () => {
      const ctx = await seedScenario();
      const path = '/api/admin/vouchers';
      await createVoucher(ctx.adminToken, path, {
        code: 'DANGCHAY',
        name: 'Đang chạy',
        discountType: 'FREE_SHIPPING',
      });
      await createVoucher(ctx.adminToken, path, {
        code: 'SAPCHAY',
        name: 'Sắp chạy',
        discountType: 'FREE_SHIPPING',
        ...period(DAY_MS, 10 * DAY_MS),
      });
      await createVoucher(ctx.adminToken, path, {
        code: 'DATAT',
        name: 'Đã tắt',
        discountType: 'FREE_SHIPPING',
        isActive: false,
      });
      const usedUp = await createVoucher(ctx.adminToken, path, {
        code: 'HETLUOT',
        name: 'Hết lượt',
        discountType: 'FREE_SHIPPING',
        usageLimit: 1,
      });
      await prisma.voucher.update({
        where: { id: usedUp.id },
        data: { usedCount: 1 },
      });

      const codesFor = async (state: string) => {
        const res = await http()
          .get(`/api/admin/vouchers?state=${state}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .expect(200);
        return res.body.data.map((v: { code: string }) => v.code);
      };
      expect(await codesFor('ONGOING')).toEqual(['DANGCHAY']);
      expect(await codesFor('UPCOMING')).toEqual(['SAPCHAY']);
      expect(await codesFor('DISABLED')).toEqual(['DATAT']);
      expect(await codesFor('USED_UP')).toEqual(['HETLUOT']);
    });
  });

  describe('checkout', () => {
    async function seedCheckoutVouchers(
      ctx: Awaited<ReturnType<typeof seedScenario>>,
    ) {
      await createVoucher(ctx.adminToken, '/api/admin/vouchers', {
        code: 'SAN10',
        name: 'Sàn giảm 10%',
        discountType: 'PERCENTAGE',
        discountValue: 10,
        maxDiscount: 100000,
        minOrderValue: 200000,
      });
      await createVoucher(ctx.seller1Token, '/api/seller/vouchers', {
        code: 'SHOPAN50',
        name: 'Shop An giảm 50K',
        discountType: 'FIXED_AMOUNT',
        discountValue: 50000,
      });
      await createVoucher(ctx.seller2Token, '/api/seller/vouchers', {
        code: 'BINHSHIP',
        name: 'Shop Bình miễn ship',
        discountType: 'FREE_SHIPPING',
      });
    }

    it('lists usable vouchers, prices the preview and rejects codes that do not apply', async () => {
      const ctx = await seedScenario();
      await seedCheckoutVouchers(ctx);
      await createVoucher(ctx.adminToken, '/api/admin/vouchers', {
        code: 'SAPTOI',
        name: 'Chưa bắt đầu',
        discountType: 'FREE_SHIPPING',
        ...period(DAY_MS, 10 * DAY_MS),
      });

      const available = await http()
        .get(`/api/vouchers/available?storeIds=${ctx.seller1.store.id}`)
        .set('Authorization', `Bearer ${ctx.customer.token}`)
        .expect(200);
      expect(available.body.data.map((v: { code: string }) => v.code)).toEqual([
        'SAN10',
        'SHOPAN50',
      ]);
      expect(available.body.data[1]).toMatchObject({
        scope: 'SHOP',
        storeId: ctx.seller1.store.id,
        remainingUses: null,
      });

      // Chỉ có hàng của Shop An trong giỏ.
      const onlyShop1 = await fillCart(ctx.customer.token, [ctx.variant1.id]);
      const preview = (voucherCodes: string[], cartItemIds = onlyShop1) =>
        http()
          .post('/api/orders/preview')
          .set('Authorization', `Bearer ${ctx.customer.token}`)
          .send({ cartItemIds, voucherCodes });

      const notFound = await preview(['KHONGCO']).expect(404);
      expect(notFound.body.error.code).toBe('VOUCHER_NOT_FOUND');

      const otherShop = await preview(['BINHSHIP']).expect(400);
      expect(otherShop.body.error).toMatchObject({
        code: 'VOUCHER_NOT_APPLICABLE',
        message: expect.stringContaining('Shop Bình'),
      });

      const minOrder = await preview(['SAN10']).expect(400);
      expect(minOrder.body.error.code).toBe('VOUCHER_MIN_ORDER_NOT_MET');

      const notStarted = await preview(['SAPTOI']).expect(400);
      expect(notStarted.body.error.code).toBe('VOUCHER_UNAVAILABLE');

      // Hai shop: 150.000 + 250.000.
      const both = await fillCart(ctx.customer.token, [ctx.variant2.id]);
      const ok = await preview(['san10', 'shopan50', 'binhship'], both).expect(
        200,
      );
      // Shop An: 150.000 - 50.000 = 100.000; Shop Bình: 250.000, ship miễn phí.
      // Sàn 10% của 350.000 = 35.000, chia theo 100.000 : 250.000 = 10.000 : 25.000.
      expect(ok.body.data).toMatchObject({
        subtotal: 400000,
        shippingFee: 60000,
        shopDiscount: 80000,
        platformDiscount: 35000,
        total: 345000,
        platformVoucher: { code: 'SAN10', amount: 35000 },
      });
      const groups = ok.body.data.groups as Array<Record<string, unknown>>;
      const byStore = new Map(
        groups.map((g) => [(g.store as { id: string }).id, g]),
      );
      expect(byStore.get(ctx.seller1.store.id)).toMatchObject({
        shopDiscount: 50000,
        platformDiscount: 10000,
        total: 120000,
        shopVoucher: { code: 'SHOPAN50' },
      });
      expect(byStore.get(ctx.seller2.store.id)).toMatchObject({
        shopDiscount: 30000,
        platformDiscount: 25000,
        total: 225000,
        shopVoucher: { code: 'BINHSHIP', discountType: 'FREE_SHIPPING' },
      });

      const twoPlatform = await createVoucher(
        ctx.adminToken,
        '/api/admin/vouchers',
        {
          code: 'SANKHAC',
          name: 'Mã sàn khác',
          discountType: 'FREE_SHIPPING',
        },
      );
      const dup = await preview(['SAN10', twoPlatform.code], both).expect(400);
      expect(dup.body.error.message).toContain('1 mã giảm giá của sàn');

      // Preview không giữ lượt dùng.
      expect(await usedCount('SAN10')).toBe(0);
    });

    it('stores the discounts on the order, reserves one use per voucher and enforces the per-customer limit', async () => {
      const ctx = await seedScenario();
      await seedCheckoutVouchers(ctx);

      const cartItemIds = await fillCart(ctx.customer.token, [
        ctx.variant1.id,
        ctx.variant2.id,
      ]);
      const res = await placeOrder(ctx.customer, cartItemIds, [
        'SAN10',
        'SHOPAN50',
        'BINHSHIP',
      ]).expect(201);
      const order = res.body.data.order;
      expect(order).toMatchObject({
        subtotal: 400000,
        shippingFee: 60000,
        shopDiscount: 80000,
        platformDiscount: 35000,
        total: 345000,
      });
      expect(order.vouchers).toHaveLength(3);
      expect(
        order.vouchers.find((v: { code: string }) => v.code === 'SAN10'),
      ).toMatchObject({
        scope: 'PLATFORM',
        amount: 35000,
        sellerOrderId: null,
        released: false,
      });

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: {
          sellerOrders: true,
          payments: true,
          voucherRedemptions: true,
        },
      });
      expect(dbOrder.payments[0].amount).toBe(345000);
      expect(dbOrder.sellerOrders.reduce((sum, so) => sum + so.total, 0)).toBe(
        345000,
      );
      const shopRedemption = dbOrder.voucherRedemptions.find(
        (r) => r.code === 'SHOPAN50',
      )!;
      const shop1Order = dbOrder.sellerOrders.find(
        (so) => so.storeId === ctx.seller1.store.id,
      )!;
      expect(shopRedemption.sellerOrderId).toBe(shop1Order.id);
      expect(await usedCount('SAN10')).toBe(1);
      expect(await usedCount('SHOPAN50')).toBe(1);

      // Seller thấy phần giảm của mình và phần sàn tài trợ.
      const sellerView = await http()
        .get(`/api/seller/orders/${shop1Order.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(200);
      expect(sellerView.body.data).toMatchObject({
        subtotal: 150000,
        shopDiscount: 50000,
        platformDiscount: 10000,
        total: 120000,
        shopVoucherCode: 'SHOPAN50',
      });

      // Mỗi khách chỉ được dùng 1 lần (perUserLimit mặc định).
      const again = await fillCart(ctx.customer.token, [ctx.variant1.id]);
      const limited = await placeOrder(ctx.customer, again, [
        'SHOPAN50',
      ]).expect(400);
      expect(limited.body.error.code).toBe('VOUCHER_USER_LIMIT_REACHED');
      // Đơn lỗi không trừ kho và không giữ lượt.
      expect(await usedCount('SHOPAN50')).toBe(1);

      // Khách đã dùng hết lượt thì mã không còn trong danh sách gợi ý.
      const available = await http()
        .get(
          `/api/vouchers/available?storeIds=${ctx.seller1.store.id},${ctx.seller2.store.id}`,
        )
        .set('Authorization', `Bearer ${ctx.customer.token}`)
        .expect(200);
      expect(available.body.data).toEqual([]);
    });

    it('lets only one of two simultaneous orders take the last use of a voucher', async () => {
      const ctx = await seedScenario();
      await createVoucher(ctx.adminToken, '/api/admin/vouchers', {
        code: 'CONMOT',
        name: 'Còn 1 lượt',
        discountType: 'FIXED_AMOUNT',
        discountValue: 20000,
        usageLimit: 1,
      });
      const other = await newCustomer('other@test.local');
      const cartA = await fillCart(ctx.customer.token, [ctx.variant1.id]);
      const cartB = await fillCart(other.token, [ctx.variant1.id]);

      const results = await Promise.all([
        placeOrder(ctx.customer, cartA, ['CONMOT']),
        placeOrder(other, cartB, ['CONMOT']),
      ]);

      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 400]);
      const loser = results.find((r) => r.status === 400)!;
      expect(loser.body.error.code).toBe('VOUCHER_USAGE_LIMIT_REACHED');
      expect(await usedCount('CONMOT')).toBe(1);
      expect(await prisma.order.count()).toBe(1);
      const inventory = await prisma.inventory.findUniqueOrThrow({
        where: { variantId: ctx.variant1.id },
      });
      expect(inventory.quantity).toBe(19);
    });

    it('gives a shop voucher back when its part is cancelled and the platform voucher back only when the whole order is cancelled', async () => {
      const ctx = await seedScenario();
      await seedCheckoutVouchers(ctx);
      const cartItemIds = await fillCart(ctx.customer.token, [
        ctx.variant1.id,
        ctx.variant2.id,
      ]);
      const order = (
        await placeOrder(ctx.customer, cartItemIds, [
          'SAN10',
          'SHOPAN50',
        ]).expect(201)
      ).body.data.order;
      const shop1Order = order.sellerOrders.find(
        (so: { store: { id: string } }) => so.store.id === ctx.seller1.store.id,
      );

      // Shop An hủy phần đơn của mình.
      await http()
        .patch(`/api/seller/orders/${shop1Order.id}/status`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ status: 'CANCELLED', reason: 'Hết hàng' })
        .expect(200);
      expect(await usedCount('SHOPAN50')).toBe(0);
      expect(await usedCount('SAN10')).toBe(1);

      const afterPartial = await http()
        .get(`/api/orders/${order.id}`)
        .set('Authorization', `Bearer ${ctx.customer.token}`)
        .expect(200);
      const released = Object.fromEntries(
        afterPartial.body.data.vouchers.map(
          (v: { code: string; released: boolean }) => [v.code, v.released],
        ),
      );
      expect(released).toEqual({ SHOPAN50: true, SAN10: false });

      // Phần còn lại bị hủy → cả đơn hủy → trả nốt mã của sàn.
      const shop2Order = order.sellerOrders.find(
        (so: { store: { id: string } }) => so.store.id === ctx.seller2.store.id,
      );
      await http()
        .post(`/api/orders/${order.id}/seller-orders/${shop2Order.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.customer.token}`)
        .send({ reason: 'Đổi ý' })
        .expect(200);
      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
      expect(await usedCount('SAN10')).toBe(0);

      // Lượt đã trả nên khách dùng lại được.
      const again = await fillCart(ctx.customer.token, [ctx.variant1.id]);
      await placeOrder(ctx.customer, again, ['SHOPAN50']).expect(201);
      expect(await usedCount('SHOPAN50')).toBe(1);
    });

    it('releases the vouchers of a VNPay order whose payment expired', async () => {
      const ctx = await seedScenario();
      await seedCheckoutVouchers(ctx);
      const cartItemIds = await fillCart(ctx.customer.token, [
        ctx.variant1.id,
        ctx.variant2.id,
      ]);
      const res = await placeOrder(
        ctx.customer,
        cartItemIds,
        ['SAN10', 'BINHSHIP'],
        PaymentMethod.VNPAY,
      ).expect(201);
      expect(res.body.data.paymentUrl).toEqual(expect.any(String));
      expect(await usedCount('SAN10')).toBe(1);

      const expired = await paymentsService.expirePendingPayments(
        new Date(Date.now() + 24 * 60 * 60 * 1000),
      );
      expect(expired).toBe(1);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: res.body.data.order.id },
        include: { voucherRedemptions: true },
      });
      expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
      expect(
        dbOrder.voucherRedemptions.every((r) => r.releasedAt !== null),
      ).toBe(true);
      expect(await usedCount('SAN10')).toBe(0);
      expect(await usedCount('BINHSHIP')).toBe(0);
    });

    it('counts the platform-funded part in shop revenue and blocks deleting a used voucher', async () => {
      const ctx = await seedScenario();
      await seedCheckoutVouchers(ctx);
      const cartItemIds = await fillCart(ctx.customer.token, [
        ctx.variant1.id,
        ctx.variant2.id,
      ]);
      const order = (
        await placeOrder(ctx.customer, cartItemIds, [
          'SAN10',
          'SHOPAN50',
        ]).expect(201)
      ).body.data.order;

      // Đánh dấu hoàn tất để vào thống kê doanh thu.
      await prisma.sellerOrder.updateMany({
        where: { orderId: order.id },
        data: { status: SellerOrderStatus.COMPLETED, completedAt: new Date() },
      });
      const shop1 = await prisma.sellerOrder.findFirstOrThrow({
        where: { orderId: order.id, storeId: ctx.seller1.store.id },
      });
      expect(shop1).toMatchObject({
        shopDiscount: 50000,
        platformDiscount: 10000,
        total: 120000,
      });

      const stats = await http()
        .get('/api/seller/stats/overview')
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(200);
      // Khách trả 120.000, sàn trả lại 10.000 cho shop.
      expect(stats.body.data.revenue).toBe(130000);

      const adminStats = await http()
        .get('/api/admin/stats/overview')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .expect(200);
      expect(adminStats.body.data.revenue).toBe(
        order.total + order.platformDiscount,
      );

      const voucher = await prisma.voucher.findUniqueOrThrow({
        where: { code: 'SHOPAN50' },
      });
      const del = await http()
        .delete(`/api/seller/vouchers/${voucher.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(409);
      expect(del.body.error.code).toBe('VOUCHER_IN_USE');

      const tooLow = await http()
        .patch(`/api/seller/vouchers/${voucher.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ usageLimit: 0 })
        .expect(400);
      expect(tooLow.body.error.code).toBe('VALIDATION_ERROR');

      // Tắt mã thay vì xóa: khách không dùng được nữa.
      await http()
        .patch(`/api/seller/vouchers/${voucher.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .send({ isActive: false, usageLimit: 1 })
        .expect(200);
      const again = await fillCart(ctx.customer.token, [ctx.variant1.id]);
      const off = await placeOrder(ctx.customer, again, ['SHOPAN50']).expect(
        400,
      );
      expect(off.body.error.code).toBe('VOUCHER_UNAVAILABLE');

      // Mã chưa dùng thì xóa được.
      const unused = await createVoucher(
        ctx.seller1Token,
        '/api/seller/vouchers',
        {
          code: 'CHUADUNG',
          name: 'Chưa dùng',
          discountType: 'FREE_SHIPPING',
        },
      );
      await http()
        .delete(`/api/seller/vouchers/${unused.id}`)
        .set('Authorization', `Bearer ${ctx.seller1Token}`)
        .expect(204);
      expect(
        await prisma.voucher.count({
          where: { scope: VoucherScope.SHOP, storeId: ctx.seller1.store.id },
        }),
      ).toBe(1);
    });
  });
});
