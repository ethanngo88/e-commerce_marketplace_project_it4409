import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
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

/**
 * T-32: các mục trong checklist bảo mật (doc 08 mục 6) chưa có test trên DB thật.
 * Mục 1, 2, 4, 9, 11 đã có ở app/core-flows/commerce e2e; mục 13, 14 kiểm tra
 * bằng công cụ (xem docs/19_T-32_Security_Review.md). Mục 16 (CSRF) thêm ở lần
 * rà soát 18/12 (doc 19 mục 5).
 */

const PASSWORD = 'matkhau123';
const XSS = '<script>alert(1)</script>';
const SQLI = "' OR 1=1 --";
const SENSITIVE_KEYS = ['passwordHash', 'tokenHash', 'password'];

/** Tạo buffer PNG giả có chữ ký đúng, độ dài tùy ý. */
function pngOfSize(bytes: number): Buffer {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  return Buffer.concat([signature, Buffer.alloc(bytes - signature.length, 1)]);
}

/** Trả về đường dẫn các key nhạy cảm xuất hiện ở bất kỳ độ sâu nào của JSON. */
function findSensitiveKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => findSensitiveKeys(v, `${path}[${i}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(SENSITIVE_KEYS.includes(k) ? [`${path}.${k}`] : []),
      ...findSensitiveKeys(v, `${path}.${k}`),
    ]);
  }
  return [];
}

describe('Security checklist (T-32, doc 08 section 6) Real-DB (e2e)', () => {
  jest.setTimeout(30_000);

  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let allowedOrigin: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    allowedOrigin = app
      .get(ConfigService)
      .get<string>('CORS_ORIGIN', 'http://localhost:3000');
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

  async function seedMarket() {
    const category = await createTestCategory(prisma, {
      name: 'Điện tử',
      slug: 'dien-tu',
    });
    const seller = await createTestSellerWithStore(prisma, {
      email: 'seller@test.local',
      storeName: 'Shop Điện Tử',
      storeSlug: 'shop-dien-tu',
    });
    const product = await createTestProduct(prisma, {
      storeId: seller.store.id,
      categoryId: category.id,
      name: 'Tai nghe bluetooth',
      slug: 'tai-nghe-bluetooth',
      price: 450000,
      stock: 20,
    });
    const admin = await createTestUser(prisma, {
      email: 'admin@test.local',
      roles: [Role.CUSTOMER, Role.ADMIN],
    });
    const alice = await createTestUser(prisma, { email: 'alice@test.local' });
    const bob = await createTestUser(prisma, { email: 'bob@test.local' });
    const aliceAddress = await createTestAddress(prisma, alice.id);
    const bobAddress = await createTestAddress(prisma, bob.id);

    return {
      category,
      seller,
      product,
      variant: product.variants[0],
      admin,
      alice,
      bob,
      aliceAddress,
      bobAddress,
      sellerToken: await signAccessToken(jwt, seller.user, [
        Role.CUSTOMER,
        Role.SELLER,
      ]),
      adminToken: await signAccessToken(jwt, admin, [
        Role.CUSTOMER,
        Role.ADMIN,
      ]),
      aliceToken: await signAccessToken(jwt, alice, [Role.CUSTOMER]),
      bobToken: await signAccessToken(jwt, bob, [Role.CUSTOMER]),
    };
  }

  describe('#3 IDOR between customers', () => {
    it('should answer 404 when Bob reads, edits or deletes Alice’s address and notifications', async () => {
      const m = await seedMarket();
      const notification = await prisma.notification.create({
        data: {
          userId: m.alice.id,
          type: 'ORDER_STATUS_CHANGED',
          title: 'Đơn hàng đã xác nhận',
          body: 'Đơn hàng của bạn đã được xác nhận',
        },
      });
      const bob = { Authorization: `Bearer ${m.bobToken}` };

      await http()
        .patch(`/api/users/me/addresses/${m.aliceAddress.id}`)
        .set(bob)
        .send({ street: 'Địa chỉ bị sửa trộm' })
        .expect(404);
      await http()
        .delete(`/api/users/me/addresses/${m.aliceAddress.id}`)
        .set(bob)
        .expect(404);
      await http()
        .patch(`/api/notifications/${notification.id}/read`)
        .set(bob)
        .expect(404);

      const list = await http()
        .get('/api/users/me/addresses')
        .set(bob)
        .expect(200);
      expect(
        (list.body.data as Array<{ id: string }>).map((a) => a.id),
      ).toEqual([m.bobAddress.id]);

      const address = await prisma.address.findUniqueOrThrow({
        where: { id: m.aliceAddress.id },
      });
      expect(address.street).toBe('12 Tạ Quang Bửu');
      const stored = await prisma.notification.findUniqueOrThrow({
        where: { id: notification.id },
      });
      expect(stored.isRead).toBe(false);
    });
  });

  describe('#5 Mass assignment', () => {
    it('should reject roles/status in registration and profile update without creating or changing anything', async () => {
      const m = await seedMarket();

      const register = await http()
        .post('/api/auth/register')
        .send({
          email: 'hacker@test.local',
          password: PASSWORD,
          fullName: 'Kẻ Gian',
          roles: ['ADMIN'],
          status: 'ACTIVE',
        })
        .expect(400);
      expect(register.body.error.code).toBe('VALIDATION_ERROR');
      expect(
        await prisma.user.count({ where: { email: 'hacker@test.local' } }),
      ).toBe(0);

      await http()
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .send({ fullName: 'Alice', roles: ['ADMIN'], email: 'x@test.local' })
        .expect(400);
      const alice = await prisma.user.findUniqueOrThrow({
        where: { id: m.alice.id },
        include: { userRoles: { include: { role: true } } },
      });
      expect(alice.email).toBe('alice@test.local');
      expect(alice.userRoles.map((r) => r.role.name)).toEqual([Role.CUSTOMER]);
    });

    it('should reject storeId, soldCount and ratingAvg sent by a seller when creating a product', async () => {
      const m = await seedMarket();
      const other = await createTestSellerWithStore(prisma, {
        email: 'other@test.local',
        storeName: 'Shop Khác',
        storeSlug: 'shop-khac',
      });

      await http()
        .post('/api/seller/products')
        .set('Authorization', `Bearer ${m.sellerToken}`)
        .send({
          name: 'Sạc dự phòng',
          categoryId: m.category.id,
          storeId: other.store.id,
          soldCount: 9999,
          ratingAvg: 5,
          variants: [{ sku: 'SDP-1', name: 'Trắng', price: 300000, stock: 3 }],
        })
        .expect(400);
      expect(
        await prisma.product.count({ where: { storeId: other.store.id } }),
      ).toBe(0);
    });
  });

  describe('#6 Client-supplied prices', () => {
    it('should reject unitPrice/total in the order body and always price from the database', async () => {
      const m = await seedMarket();
      const alice = { Authorization: `Bearer ${m.aliceToken}` };
      const cart = await http()
        .post('/api/cart/items')
        .set(alice)
        .send({ variantId: m.variant.id, quantity: 2 })
        .expect(201);
      const cartItemIds = (
        cart.body.data.groups as Array<{ items: Array<{ id: string }> }>
      ).flatMap((g) => g.items.map((i) => i.id));

      await http()
        .post('/api/cart/items')
        .set(alice)
        .send({ variantId: m.variant.id, quantity: 1, unitPrice: 1000 })
        .expect(400);

      const forged = await http()
        .post('/api/orders')
        .set(alice)
        .send({
          cartItemIds,
          addressId: m.aliceAddress.id,
          paymentMethod: 'COD',
          total: 1000,
          items: [{ variantId: m.variant.id, unitPrice: 1000 }],
        })
        .expect(400);
      expect(forged.body.error.code).toBe('VALIDATION_ERROR');
      expect(await prisma.order.count()).toBe(0);

      const order = await http()
        .post('/api/orders')
        .set(alice)
        .send({
          cartItemIds,
          addressId: m.aliceAddress.id,
          paymentMethod: 'COD',
        })
        .expect(201);
      expect(order.body.data.order.subtotal).toBe(900000);
    });
  });

  describe('#7 Injection', () => {
    it('should treat SQL fragments in search, sort and login as plain data', async () => {
      await seedMarket();

      const search = await http()
        .get('/api/products')
        .query({ q: SQLI })
        .expect(200);
      expect(search.body.data).toHaveLength(0);

      const all = await http().get('/api/products').expect(200);
      expect(all.body.data).toHaveLength(1);

      await http()
        .get('/api/products')
        .query({ sort: 'price_asc; DROP TABLE products' })
        .expect(400);

      await http()
        .post('/api/auth/login')
        .send({ email: SQLI, password: SQLI })
        .expect(400);
      const login = await http()
        .post('/api/auth/login')
        .send({ email: 'alice@test.local', password: SQLI })
        .expect(401);
      expect(login.body.error.code).toBe('INVALID_CREDENTIALS');

      expect(await prisma.product.count()).toBe(1);
    });

    it('should reject operator objects and drop prototype keys', async () => {
      const m = await seedMarket();

      // Kiểu "NoSQL injection": object thay cho chuỗi.
      const operators = await http()
        .post('/api/auth/login')
        .send({ email: { $ne: null }, password: { $gt: '' } })
        .expect(400);
      expect(operators.body.error.code).toBe('VALIDATION_ERROR');

      // Prototype pollution qua JSON: class-transformer bỏ qua key `__proto__` và
      // `constructor`, nên DTO chỉ còn field hợp lệ và prototype dùng chung không đổi.
      for (const body of [
        '{"fullName":"Alice","__proto__":{"roles":["ADMIN"],"polluted":true}}',
        '{"fullName":"Alice","constructor":{"prototype":{"polluted":true}}}',
      ]) {
        const res = await http()
          .patch('/api/users/me')
          .set('Authorization', `Bearer ${m.aliceToken}`)
          .set('Content-Type', 'application/json')
          .send(body)
          .expect(200);
        expect(res.body.data.fullName).toBe('Alice');
        expect(res.body.data.polluted).toBeUndefined();
        expect(res.body.data.roles).toEqual([Role.CUSTOMER]);
      }
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      const me = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .expect(200);
      expect(me.body.data.user.roles).toEqual([Role.CUSTOMER]);

      // SQL trong path param và tham số lặp lại: 400, không phải 500.
      await http()
        .get(`/api/orders/${encodeURIComponent(SQLI)}`)
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .expect(400);
      await http().get('/api/products?sort=newest&sort=price_asc').expect(400);
    });

    it('should answer 400, not 500, to text PostgreSQL cannot store and to very deep JSON', async () => {
      const m = await seedMarket();
      const expectInvalid = async (req: request.Test) => {
        const res = await req.expect(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      };

      for (const path of [
        '/api/products?q=%00',
        '/api/products?categorySlug=%00',
        '/api/products/%00',
        '/api/stores/%00',
        '/api/categories/%00',
      ]) {
        await expectInvalid(http().get(path));
      }
      for (const fullName of ['A\0B', 'A\ud800B']) {
        await expectInvalid(
          http()
            .patch('/api/users/me')
            .set('Authorization', `Bearer ${m.aliceToken}`)
            .send({ fullName }),
        );
      }

      // 40 KB, dưới giới hạn 100 KB của body, nhưng lồng 20.000 cấp.
      await expectInvalid(
        http()
          .post('/api/auth/login')
          .set('Content-Type', 'application/json')
          .send(`{"email":${'['.repeat(20_000)}${']'.repeat(20_000)}}`),
      );
    });
  });

  describe('#8 XSS', () => {
    it('should store script tags verbatim and return them only as JSON strings', async () => {
      const m = await seedMarket();

      const product = await http()
        .post('/api/seller/products')
        .set('Authorization', `Bearer ${m.sellerToken}`)
        .send({
          name: `${XSS} Loa mini`,
          description: `<img src=x onerror=alert(1)>`,
          categoryId: m.category.id,
          variants: [{ sku: 'LOA-1', name: 'Đen', price: 200000, stock: 3 }],
        })
        .expect(201);
      expect(product.headers['content-type']).toMatch(/application\/json/);
      expect(product.body.data.name).toBe(`${XSS} Loa mini`);

      const store = await http()
        .patch('/api/seller/store')
        .set('Authorization', `Bearer ${m.sellerToken}`)
        .send({ description: XSS })
        .expect(200);
      expect(
        store.body.data.store?.description ?? store.body.data.description,
      ).toBe(XSS);

      const publicStore = await http()
        .get('/api/stores/shop-dien-tu')
        .expect(200);
      expect(publicStore.headers['content-type']).toMatch(/application\/json/);
      expect(publicStore.headers['x-content-type-options']).toBe('nosniff');
      expect(publicStore.headers['content-security-policy']).toContain(
        "default-src 'self'",
      );
    });
  });

  describe('#10 Upload', () => {
    async function draftProductId(token: string, categoryId: string) {
      const res = await http()
        .post('/api/seller/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Sản phẩm test upload',
          categoryId,
          variants: [
            { sku: 'UP-1', name: 'Mặc định', price: 100000, stock: 1 },
          ],
        })
        .expect(201);
      return res.body.data.id as string;
    }

    it('should reject files over 5MB, fake images and SVG before reaching Cloudinary', async () => {
      const m = await seedMarket();
      const productId = await draftProductId(m.sellerToken, m.category.id);
      const upload = (buffer: Buffer, filename: string, contentType: string) =>
        http()
          .post(`/api/seller/products/${productId}/images`)
          .set('Authorization', `Bearer ${m.sellerToken}`)
          .attach('files', buffer, { filename, contentType });

      const tooBig = await upload(
        pngOfSize(5 * 1024 * 1024 + 1),
        'big.png',
        'image/png',
      );
      expect(tooBig.status).toBe(400);
      expect(tooBig.body.error.code).toBe('INVALID_FILE');

      const wayTooBig = await upload(
        pngOfSize(7 * 1024 * 1024),
        'huge.png',
        'image/png',
      );
      expect(wayTooBig.status).toBe(413);
      expect(wayTooBig.body.error.code).toBe('PAYLOAD_TOO_LARGE');

      const exe = await upload(
        Buffer.concat([Buffer.from('MZ'), Buffer.alloc(1024)]),
        'virus.jpg',
        'image/jpeg',
      );
      expect(exe.status).toBe(400);
      expect(exe.body.error.code).toBe('INVALID_FILE');

      const svg = await upload(
        Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${XSS}</svg>`),
        'logo.png',
        'image/png',
      );
      expect(svg.status).toBe(400);

      const svgMime = await upload(
        Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`),
        'logo.svg',
        'image/svg+xml',
      );
      expect(svgMime.status).toBe(400);

      const logo = await http()
        .post('/api/seller/store/logo')
        .set('Authorization', `Bearer ${m.sellerToken}`)
        .attach('file', pngOfSize(5 * 1024 * 1024 + 1), {
          filename: 'logo.png',
          contentType: 'image/png',
        });
      expect(logo.status).toBe(400);

      expect(await prisma.productImage.count({ where: { productId } })).toBe(0);
    });
  });

  describe('#12 Information disclosure', () => {
    it('should never return password or token hashes from endpoints that embed users', async () => {
      const m = await seedMarket();
      await prisma.refreshToken.create({
        data: {
          userId: m.alice.id,
          tokenHash: 'hash-only-for-test',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });

      const registered = await http()
        .post('/api/auth/register')
        .send({
          email: 'new@test.local',
          password: PASSWORD,
          fullName: 'Người Mới',
        })
        .expect(201);
      const loggedIn = await http()
        .post('/api/auth/login')
        .send({ email: 'new@test.local', password: PASSWORD })
        .expect(200);

      const alice = { Authorization: `Bearer ${m.aliceToken}` };
      const cart = await http()
        .post('/api/cart/items')
        .set(alice)
        .send({ variantId: m.variant.id, quantity: 1 })
        .expect(201);
      const cartItemIds = (
        cart.body.data.groups as Array<{ items: Array<{ id: string }> }>
      ).flatMap((g) => g.items.map((i) => i.id));
      const order = await http()
        .post('/api/orders')
        .set(alice)
        .send({
          cartItemIds,
          addressId: m.aliceAddress.id,
          paymentMethod: 'COD',
        })
        .expect(201);
      const orderId = order.body.data.order.id as string;
      const sellerOrderId = order.body.data.order.sellerOrders[0].id as string;

      const responses: Array<[string, unknown]> = [
        ['POST /auth/register', registered.body],
        ['POST /auth/login', loggedIn.body],
        ['POST /orders', order.body],
      ];
      const gets: Array<[string, string]> = [
        ['/api/auth/me', m.aliceToken],
        ['/api/users/me', m.aliceToken],
        [`/api/orders/${orderId}`, m.aliceToken],
        ['/api/seller/orders', m.sellerToken],
        [`/api/seller/orders/${sellerOrderId}`, m.sellerToken],
        ['/api/admin/users', m.adminToken],
        [`/api/admin/users/${m.alice.id}`, m.adminToken],
        ['/api/admin/sellers', m.adminToken],
        [`/api/admin/sellers/${m.seller.seller.id}`, m.adminToken],
        ['/api/admin/orders', m.adminToken],
        [`/api/admin/orders/${orderId}`, m.adminToken],
        ['/api/admin/payments', m.adminToken],
        ['/api/sellers/me', m.sellerToken],
        ['/api/stores/shop-dien-tu', m.aliceToken],
        [`/api/products/${m.product.slug}`, m.aliceToken],
      ];
      for (const [path, token] of gets) {
        const res = await http()
          .get(path)
          .set('Authorization', `Bearer ${token}`);
        expect({ path, status: res.status }).toEqual({ path, status: 200 });
        responses.push([path, res.body]);
      }

      for (const [label, body] of responses) {
        expect({ label, leaks: findSensitiveKeys(body) }).toEqual({
          label,
          leaks: [],
        });
      }
    });
  });

  describe('#15 CORS', () => {
    it('should allow the configured web origin and refuse unknown origins', async () => {
      const ok = await http()
        .options('/api/auth/login')
        .set('Origin', allowedOrigin)
        .set('Access-Control-Request-Method', 'POST');
      expect(ok.headers['access-control-allow-origin']).toBe(allowedOrigin);
      expect(ok.headers['access-control-allow-credentials']).toBe('true');

      // `cors` với origin cố định luôn trả đúng origin đã cấu hình. Trình duyệt
      // chặn vì header không khớp origin của trang lạ; chỉ cần không phản chiếu
      // origin lạ và không dùng `*` (vốn không được đi kèm credentials).
      for (const res of [
        await http()
          .options('/api/auth/login')
          .set('Origin', 'https://evil.example')
          .set('Access-Control-Request-Method', 'POST'),
        await http().get('/api/products').set('Origin', 'https://evil.example'),
      ]) {
        const header = res.headers['access-control-allow-origin'];
        expect(header).not.toBe('https://evil.example');
        expect(header).not.toBe('*');
      }
    });
  });

  describe('#16 CSRF', () => {
    const EVIL = 'https://evil.example';

    /** Đăng ký qua frontend hợp lệ, trả cookie refresh token như trình duyệt đang giữ. */
    async function registerFromWeb(email: string) {
      const res = await http()
        .post('/api/auth/register')
        .set('Origin', allowedOrigin)
        .send({ email, password: PASSWORD, fullName: 'Nạn Nhân' })
        .expect(201);
      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      const refresh = cookies.find((c) => c.startsWith('refreshToken='));
      expect(refresh).toBeDefined();
      return {
        cookie: refresh!.split(';')[0],
        accessToken: res.body.data.accessToken as string,
      };
    }

    it('should not let another site use the refresh cookie', async () => {
      const victim = await registerFromWeb('victim@test.local');

      for (const headers of [
        { Origin: EVIL },
        { Origin: 'null' },
        { 'Sec-Fetch-Site': 'cross-site' },
      ]) {
        const res = await http()
          .post('/api/auth/refresh')
          .set('Cookie', victim.cookie)
          .set(headers)
          .expect(403);
        expect(res.body.error.code).toBe('CROSS_SITE_REQUEST_REJECTED');
        expect(res.headers['set-cookie']).toBeUndefined();
      }

      // Cookie cũ chưa bị dùng (nếu đã xoay vòng thì lần này bị coi là dùng lại token).
      const ok = await http()
        .post('/api/auth/refresh')
        .set('Cookie', victim.cookie)
        .set('Origin', allowedOrigin)
        .expect(200);
      expect(ok.body.data.accessToken).toEqual(expect.any(String));
    });

    it('should refuse login CSRF from a hidden HTML form', async () => {
      const attacker = await registerFromWeb('attacker@test.local');
      expect(attacker.accessToken).toEqual(expect.any(String));
      const form = { email: 'attacker@test.local', password: PASSWORD };

      // Form trên site khác: trình duyệt gửi Origin của site đó.
      const crossSite = await http()
        .post('/api/auth/login')
        .set('Origin', EVIL)
        .type('form')
        .send(form)
        .expect(403);
      expect(crossSite.headers['set-cookie']).toBeUndefined();

      // Kể cả khi Origin hợp lệ, API không nhận body dạng form hay text.
      for (const send of [
        () =>
          http()
            .post('/api/auth/login')
            .set('Origin', allowedOrigin)
            .type('form')
            .send(form),
        () =>
          http()
            .post('/api/auth/login')
            .set('Origin', allowedOrigin)
            .set('Content-Type', 'text/plain')
            .send(JSON.stringify(form)),
      ]) {
        const res = await send().expect(415);
        expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
        expect(res.headers['set-cookie']).toBeUndefined();
      }

      // Frontend thật (JSON, đúng origin) vẫn đăng nhập được.
      await http()
        .post('/api/auth/login')
        .set('Origin', allowedOrigin)
        .send(form)
        .expect(200);
    });

    it('should block writes from another site even with a token, but not reads', async () => {
      const m = await seedMarket();

      await http()
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .set('Origin', EVIL)
        .send({ fullName: 'Bị đổi tên' })
        .expect(403);
      await http()
        .delete(`/api/users/me/addresses/${m.aliceAddress.id}`)
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(403);

      const alice = await prisma.user.findUniqueOrThrow({
        where: { id: m.alice.id },
      });
      expect(alice.fullName).not.toBe('Bị đổi tên');
      expect(
        await prisma.address.count({ where: { id: m.aliceAddress.id } }),
      ).toBe(1);

      // Đọc từ site khác không bị guard chặn; CORS mới là lớp không cho đọc kết quả.
      await http().get('/api/products').set('Origin', EVIL).expect(200);

      // Frontend thật và request không có Origin (server, curl) vẫn ghi được.
      await http()
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .set('Origin', allowedOrigin)
        .send({ fullName: 'Alice Nguyễn' })
        .expect(200);
      await http()
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${m.aliceToken}`)
        .send({ fullName: 'Alice' })
        .expect(200);
    });
  });
});
