import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import { NotificationType } from '../src/common/events/domain-events';
import { ProductStatus, SellerStatus } from '../src/generated/prisma/client';
import { ROTATION_GRACE_MS } from '../src/modules/auth/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { configureApp } from '../src/setup-app';
import { CloudinaryService } from '../src/upload/cloudinary.service';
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
 * T-29: các kịch bản integration test còn thiếu trong doc 08 mục 4
 * (IT-01 → IT-05, IT-18 → IT-20), chạy trên PostgreSQL thật `marketplace_test`.
 * Cloudinary là dịch vụ ngoài nên được thay bằng bản giả (doc 08 mục 4).
 */

/** Ảnh PNG 1x1 hợp lệ: chữ ký file thật, để qua được bước kiểm tra magic bytes. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const TEST_PASSWORD = 'matkhau123';

const fakeCloudinary = {
  uploadImage: jest.fn((_file: Express.Multer.File, folder: string) =>
    Promise.resolve({
      url: `https://res.cloudinary.com/demo/image/upload/${folder}/fake.png`,
      publicId: `${folder}/fake-${Date.now()}`,
    }),
  ),
  deleteImage: jest.fn(() => Promise.resolve()),
};

/** Lấy giá trị cookie refreshToken từ header Set-Cookie của response. */
function refreshCookieFrom(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('refreshToken='));
  if (!cookie) {
    throw new Error('Response không đặt cookie refreshToken');
  }
  return cookie.split(';')[0];
}

describe('Core flows (T-29: IT-01..IT-05, IT-18..IT-20) Real-DB Integration (e2e)', () => {
  jest.setTimeout(30_000);

  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  const authThrottleLimit = process.env.AUTH_THROTTLE_LIMIT;

  beforeAll(async () => {
    // Mọi request của test đi từ một IP; giới hạn theo IP được kiểm tra ở app.e2e-spec.
    process.env.AUTH_THROTTLE_LIMIT = '1000';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CloudinaryService)
      .useValue(fakeCloudinary)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (authThrottleLimit === undefined) {
      delete process.env.AUTH_THROTTLE_LIMIT;
    } else {
      process.env.AUTH_THROTTLE_LIMIT = authThrottleLimit;
    }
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

  async function registerUser(email: string, fullName = 'Lê Văn Mới') {
    const res = await http()
      .post('/api/auth/register')
      .send({ email, password: TEST_PASSWORD, fullName })
      .expect(201);
    return {
      id: res.body.data.user.id as string,
      accessToken: res.body.data.accessToken as string,
      cookie: refreshCookieFrom(res),
    };
  }

  async function createAdminToken() {
    const admin = await createTestUser(prisma, {
      email: 'admin@test.local',
      fullName: 'Quản Trị Viên',
      roles: [Role.CUSTOMER, Role.ADMIN],
    });
    return signAccessToken(jwt, admin, [Role.CUSTOMER, Role.ADMIN]);
  }

  describe('IT-01: register → me → refresh → logout', () => {
    it('should keep the session working through refresh and reject refresh after logout', async () => {
      const user = await registerUser('it01@test.local');

      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(stored.passwordHash).not.toBe(TEST_PASSWORD);
      expect(stored.passwordHash.startsWith('$2')).toBe(true);

      const me = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200);
      expect(me.body.data.user.email).toBe('it01@test.local');
      expect(me.body.data.user).not.toHaveProperty('passwordHash');

      const login = await http()
        .post('/api/auth/login')
        .send({ email: 'IT01@test.local', password: TEST_PASSWORD })
        .expect(200);
      const loginCookie = refreshCookieFrom(login);

      const refreshed = await http()
        .post('/api/auth/refresh')
        .set('Cookie', loginCookie)
        .expect(200);
      const newAccess = refreshed.body.data.accessToken as string;
      const rotatedCookie = refreshCookieFrom(refreshed);
      expect(rotatedCookie).not.toBe(loginCookie);

      await http()
        .get('/api/users/me')
        .set('Authorization', `Bearer ${newAccess}`)
        .expect(200);

      await http()
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${newAccess}`)
        .set('Cookie', rotatedCookie)
        .expect(204);

      const afterLogout = await http()
        .post('/api/auth/refresh')
        .set('Cookie', rotatedCookie)
        .expect(401);
      expect(afterLogout.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    });

    it('should revoke every session when an already rotated refresh token is reused', async () => {
      const user = await registerUser('it01-reuse@test.local');

      const first = await http()
        .post('/api/auth/refresh')
        .set('Cookie', user.cookie)
        .expect(200);
      const currentCookie = refreshCookieFrom(first);

      // Kẻ gian dùng lại cookie cũ đã bị xoay vòng từ lâu.
      await prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: { not: null } },
        data: { revokedAt: new Date(Date.now() - ROTATION_GRACE_MS - 1000) },
      });
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', user.cookie)
        .expect(401);

      // Phiên hợp lệ hiện tại cũng bị thu hồi theo.
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', currentCookie)
        .expect(401);
      const active = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(active).toBe(0);
    });

    it('should keep the user signed in when several tabs refresh at the same time', async () => {
      const user = await registerUser('it01-tabs@test.local');

      const tabs = await Promise.all(
        [1, 2, 3, 4].map(() =>
          http()
            .post('/api/auth/refresh')
            .set('Cookie', user.cookie)
            .expect(200),
        ),
      );

      const cookies = new Set(tabs.map(refreshCookieFrom));
      expect(cookies.size).toBe(1);
      const [cookie] = cookies;
      await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
      const active = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(active).toBe(1);

      // Đăng xuất thì khoảng ân hạn không cứu được token nào trong chuỗi.
      await prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', user.cookie)
        .expect(401);
    });

    it('should make an account wait after 10 wrong passwords, even with the right one', async () => {
      await registerUser('it01-lock@test.local');
      const login = (password: string) =>
        http()
          .post('/api/auth/login')
          .send({ email: 'it01-lock@test.local', password });

      for (let i = 0; i < 10; i++) {
        await login(`saimatkhau${i}`).expect(401);
      }
      const locked = await login(TEST_PASSWORD).expect(429);
      expect(locked.body.error.message).toContain('thử lại sau 15 phút');
    });

    it('should reject a wrong password with INVALID_CREDENTIALS and a duplicate email with 409', async () => {
      await registerUser('it01-dup@test.local');

      const wrong = await http()
        .post('/api/auth/login')
        .send({ email: 'it01-dup@test.local', password: 'saimatkhau1' })
        .expect(401);
      expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

      await http()
        .post('/api/auth/register')
        .send({
          email: 'IT01-DUP@test.local',
          password: TEST_PASSWORD,
          fullName: 'Trùng Email',
        })
        .expect(409);
    });
  });

  describe('IT-02 & IT-04: authorization with real users', () => {
    it('should return 401 without token and 403 for a customer on seller/admin routes', async () => {
      const customer = await registerUser('it02@test.local');

      await http().get('/api/seller/products').expect(401);
      await http().get('/api/admin/users').expect(401);

      for (const path of [
        '/api/seller/products',
        '/api/seller/orders',
        '/api/seller/inventory',
        '/api/admin/users',
        '/api/admin/sellers',
        '/api/admin/stats/overview',
      ]) {
        const res = await http()
          .get(path)
          .set('Authorization', `Bearer ${customer.accessToken}`);
        expect({ path, status: res.status }).toEqual({ path, status: 403 });
      }
    });

    it('IT-04: should return 403 SELLER_NOT_APPROVED for a PENDING seller creating a product', async () => {
      const category = await createTestCategory(prisma);
      const pending = await createTestSellerWithStore(prisma, {
        email: 'pending@test.local',
        storeName: 'Shop Chờ Duyệt',
        storeSlug: 'shop-cho-duyet',
        status: SellerStatus.PENDING,
      });
      const token = await signAccessToken(jwt, pending.user, [
        Role.CUSTOMER,
        Role.SELLER,
      ]);

      const res = await http()
        .post('/api/seller/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Sản phẩm chưa được phép',
          categoryId: category.id,
          variants: [
            { sku: 'PEND-1', name: 'Mặc định', price: 100000, stock: 1 },
          ],
        })
        .expect(403);
      expect(res.body.error.code).toBe('SELLER_NOT_APPROVED');
      expect(await prisma.product.count()).toBe(0);
    });
  });

  describe('IT-03: seller registration → admin approval → product → publish', () => {
    it('should make the published product visible in GET /api/products', async () => {
      const category = await createTestCategory(prisma, {
        name: 'Đồ gia dụng',
        slug: 'do-gia-dung',
      });
      const adminToken = await createAdminToken();
      const user = await registerUser('it03@test.local', 'Phạm Thị Bán');

      const registered = await http()
        .post('/api/sellers/register')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({
          businessName: 'Hộ kinh doanh Bếp Việt',
          phone: '0912345678',
          storeName: 'Bếp Việt',
        })
        .expect(201);
      const sellerId = registered.body.data.seller.id as string;
      expect(registered.body.data.seller.status).toBe('PENDING');
      expect(registered.body.data.store.name).toBe('Bếp Việt');

      // Admin được báo có hồ sơ mới, kèm tên cửa hàng để mở đúng hồ sơ.
      await waitFor(() =>
        prisma.notification.count({
          where: {
            type: NotificationType.ADMIN_SELLER_PENDING,
            data: { path: ['storeName'], equals: 'Bếp Việt' },
          },
        }),
      );

      // Chưa duyệt thì chưa có quyền SELLER.
      await http()
        .get('/api/seller/products')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(403);

      await http()
        .patch(`/api/admin/sellers/${sellerId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'APPROVED' })
        .expect(200);

      // Access token cũ chưa có role SELLER; refresh để lấy token mới.
      const refreshed = await http()
        .post('/api/auth/refresh')
        .set('Cookie', user.cookie)
        .expect(200);
      const sellerToken = refreshed.body.data.accessToken as string;

      const created = await http()
        .post('/api/seller/products')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({
          name: 'Nồi chiên không dầu 5L',
          description: 'Nồi chiên dung tích 5 lít',
          categoryId: category.id,
          variants: [{ sku: 'NCKD-5L', name: 'Đen', price: 1290000, stock: 7 }],
        })
        .expect(201);
      const productId = created.body.data.id as string;
      expect(created.body.data.status).toBe(ProductStatus.DRAFT);

      // Thiếu ảnh thì chưa đăng bán được.
      await http()
        .patch(`/api/seller/products/${productId}/status`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ status: 'ACTIVE' })
        .expect(400);

      await http()
        .post(`/api/seller/products/${productId}/images`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .attach('files', PNG_1X1, {
          filename: 'noi-chien.png',
          contentType: 'image/png',
        })
        .expect(201);

      await http()
        .patch(`/api/seller/products/${productId}/status`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ status: 'ACTIVE' })
        .expect(200);

      const list = await http()
        .get('/api/products')
        .query({ q: 'noi chien' })
        .expect(200);
      const found = (
        list.body.data as Array<{ id: string; name: string }>
      ).find((p) => p.id === productId);
      expect(found?.name).toBe('Nồi chiên không dầu 5L');

      const notification = await prisma.notification.findFirst({
        where: { userId: user.id, type: NotificationType.SELLER_APPROVED },
      });
      expect(notification).not.toBeNull();
    });
  });

  describe('IT-05: seller A cannot touch products of seller B', () => {
    it('should answer 404 and leave the product unchanged', async () => {
      const category = await createTestCategory(prisma);
      const sellerA = await createTestSellerWithStore(prisma, {
        email: 'a@test.local',
        storeName: 'Shop A',
        storeSlug: 'shop-a',
      });
      const sellerB = await createTestSellerWithStore(prisma, {
        email: 'b@test.local',
        storeName: 'Shop B',
        storeSlug: 'shop-b',
      });
      const productB = await createTestProduct(prisma, {
        storeId: sellerB.store.id,
        categoryId: category.id,
        name: 'Giày thể thao B',
        slug: 'giay-the-thao-b',
        price: 500000,
        stock: 5,
      });
      const variantB = productB.variants[0];
      const tokenA = await signAccessToken(jwt, sellerA.user, [
        Role.CUSTOMER,
        Role.SELLER,
      ]);
      const auth = { Authorization: `Bearer ${tokenA}` };

      const attempts: Array<[string, request.Test]> = [
        [
          'GET product',
          http().get(`/api/seller/products/${productB.id}`).set(auth),
        ],
        [
          'PATCH product',
          http()
            .patch(`/api/seller/products/${productB.id}`)
            .set(auth)
            .send({ name: 'Bị sửa trộm' }),
        ],
        [
          'PATCH status',
          http()
            .patch(`/api/seller/products/${productB.id}/status`)
            .set(auth)
            .send({ status: 'HIDDEN' }),
        ],
        [
          'PATCH variant',
          http()
            .patch(
              `/api/seller/products/${productB.id}/variants/${variantB.id}`,
            )
            .set(auth)
            .send({ price: 1000 }),
        ],
        [
          'POST image',
          http()
            .post(`/api/seller/products/${productB.id}/images`)
            .set(auth)
            .attach('files', PNG_1X1, {
              filename: 'x.png',
              contentType: 'image/png',
            }),
        ],
        [
          'DELETE product',
          http().delete(`/api/seller/products/${productB.id}`).set(auth),
        ],
      ];
      for (const [label, req] of attempts) {
        const res = await req;
        expect({ label, status: res.status }).toEqual({ label, status: 404 });
      }

      const after = await prisma.product.findUniqueOrThrow({
        where: { id: productB.id },
        include: { variants: true, images: true },
      });
      expect(after.name).toBe('Giày thể thao B');
      expect(after.status).toBe(ProductStatus.ACTIVE);
      expect(after.deletedAt).toBeNull();
      expect(Number(after.variants[0].price)).toBe(500000);
      expect(after.images).toHaveLength(1);
    });
  });

  describe('IT-18: Vietnamese search without diacritics', () => {
    it('should find "Áo thun" when searching "ao thun" in any letter case', async () => {
      const category = await createTestCategory(prisma);
      const seller = await createTestSellerWithStore(prisma, {
        email: 's18@test.local',
        storeName: 'Shop Thời Trang',
        storeSlug: 'shop-thoi-trang',
      });
      const shirt = await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: 'Áo thun cổ tròn',
        slug: 'ao-thun-co-tron',
        price: 120000,
        stock: 3,
      });
      await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: 'Quần kaki',
        slug: 'quan-kaki',
        price: 300000,
        stock: 3,
      });
      await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: 'Áo thun bản nháp',
        slug: 'ao-thun-ban-nhap',
        price: 99000,
        stock: 3,
        status: ProductStatus.DRAFT,
      });

      for (const q of ['ao thun', 'AO THUN', 'Áo Thun', 'thun']) {
        const res = await http().get('/api/products').query({ q }).expect(200);
        const ids = (res.body.data as Array<{ id: string }>).map((p) => p.id);
        expect({ q, ids }).toEqual({ q, ids: [shirt.id] });
      }

      const none = await http()
        .get('/api/products')
        .query({ q: 'ao so mi' })
        .expect(200);
      expect(none.body.data).toHaveLength(0);
    });

    it('should match the start of a word and treat special characters as text', async () => {
      const category = await createTestCategory(prisma);
      const seller = await createTestSellerWithStore(prisma, {
        email: 's18b@test.local',
        storeName: 'Shop Tổng Hợp',
        storeSlug: 'shop-tong-hop',
      });
      const names = [
        'Áo len (áo ấm)',
        'Sách Giao tiếp',
        'Bộ dao inox',
        'C++ 50%',
      ];
      for (const [index, name] of names.entries()) {
        await createTestProduct(prisma, {
          storeId: seller.store.id,
          categoryId: category.id,
          name,
          slug: `it18b-${index}`,
          price: 100000,
          stock: 3,
        });
      }

      const cases: Array<[string, string[]]> = [
        ['ao', ['Áo len (áo ấm)']],
        ['áo am', ['Áo len (áo ấm)']],
        ['dao', ['Bộ dao inox']],
        ['(ao', ['Áo len (áo ấm)']],
        ['c++', ['C++ 50%']],
        ['50%', ['C++ 50%']],
        ['.*', []],
        ['\\', []],
        // Ngoặc toàn khổ: unaccent đổi thành "(" thường.
        ['（ao', ['Áo len (áo ấm)']],
      ];
      for (const [q, expected] of cases) {
        const res = await http().get('/api/products').query({ q }).expect(200);
        const found = (res.body.data as Array<{ name: string }>).map(
          (p) => p.name,
        );
        expect({ q, found }).toEqual({ q, found: expected });
      }
    });

    it('should ignore diacritics in the admin and seller lists too', async () => {
      const category = await createTestCategory(prisma);
      const seller = await createTestSellerWithStore(prisma, {
        email: 's18c@test.local',
        storeName: 'Bình Minh Tech',
        storeSlug: 'binh-minh-tech',
      });
      await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: 'Đèn ngủ gỗ',
        slug: 'den-ngu-go',
        price: 279000,
        stock: 3,
      });
      const admin = await createAdminToken();
      const sellerToken = await signAccessToken(jwt, seller.user, [
        Role.CUSTOMER,
        Role.SELLER,
      ]);

      const total = async (path: string, token: string, q: string) => {
        const res = await http()
          .get(path)
          .query({ q })
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        return res.body.meta.total as number;
      };
      for (const q of ['den ngu', 'ĐÈN NGỦ', 'đèn']) {
        expect(await total('/api/admin/products', admin, q)).toBe(1);
        expect(await total('/api/seller/products', sellerToken, q)).toBe(1);
        expect(await total('/api/seller/inventory', sellerToken, q)).toBe(1);
      }
      expect(await total('/api/admin/products', admin, 'binh minh')).toBe(1);
      expect(await total('/api/admin/sellers', admin, 'binh minh')).toBe(1);
      expect(await total('/api/admin/products', admin, 'khong co')).toBe(0);
      // Từ khóa có dấu thì tìm đúng dấu.
      expect(await total('/api/admin/products', admin, 'đen')).toBe(0);
    });
  });

  describe('IT-19: admin bans a user', () => {
    it('should reject login, refresh and the still valid access token', async () => {
      const adminToken = await createAdminToken();
      const victim = await registerUser('it19@test.local');

      await http()
        .get('/api/users/me')
        .set('Authorization', `Bearer ${victim.accessToken}`)
        .expect(200);

      await http()
        .patch(`/api/admin/users/${victim.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'BANNED' })
        .expect(200);

      const login = await http()
        .post('/api/auth/login')
        .send({ email: 'it19@test.local', password: TEST_PASSWORD })
        .expect(403);
      expect(login.body.error.code).toBe('ACCOUNT_BANNED');

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', victim.cookie)
        .expect(401);

      await http()
        .get('/api/users/me')
        .set('Authorization', `Bearer ${victim.accessToken}`)
        .expect(401);

      // Gỡ khóa thì đăng nhập lại được.
      await http()
        .patch(`/api/admin/users/${victim.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ACTIVE' })
        .expect(200);
      const again = await http()
        .post('/api/auth/login')
        .send({ email: 'it19@test.local', password: TEST_PASSWORD })
        .expect(200);
      await http()
        .get('/api/users/me')
        .set('Authorization', `Bearer ${again.body.data.accessToken}`)
        .expect(200);
    });
  });

  describe('IT-20: notifications', () => {
    it('should notify the seller of a new order and the customer of each status change', async () => {
      const category = await createTestCategory(prisma);
      const seller = await createTestSellerWithStore(prisma, {
        email: 's20@test.local',
        storeName: 'Shop Thông Báo',
        storeSlug: 'shop-thong-bao',
      });
      const product = await createTestProduct(prisma, {
        storeId: seller.store.id,
        categoryId: category.id,
        name: 'Bình giữ nhiệt',
        slug: 'binh-giu-nhiet',
        price: 200000,
        stock: 5,
      });
      const customer = await createTestUser(prisma, {
        email: 'c20@test.local',
        roles: [Role.CUSTOMER],
      });
      const address = await createTestAddress(prisma, customer.id);
      const customerToken = await signAccessToken(jwt, customer, [
        Role.CUSTOMER,
      ]);
      const sellerToken = await signAccessToken(jwt, seller.user, [
        Role.CUSTOMER,
        Role.SELLER,
      ]);

      const cart = await http()
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ variantId: product.variants[0].id, quantity: 1 })
        .expect(201);
      const cartItemIds = (
        cart.body.data.groups as Array<{ items: Array<{ id: string }> }>
      ).flatMap((g) => g.items.map((i) => i.id));
      const order = await http()
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ cartItemIds, addressId: address.id, paymentMethod: 'COD' })
        .expect(201);
      const sellerOrderId = order.body.data.order.sellerOrders[0].id as string;

      await waitFor(async () =>
        prisma.notification.count({
          where: { userId: seller.user.id, type: NotificationType.ORDER_NEW },
        }),
      );

      for (const status of ['CONFIRMED', 'SHIPPING']) {
        await http()
          .patch(`/api/seller/orders/${sellerOrderId}/status`)
          .set('Authorization', `Bearer ${sellerToken}`)
          .send({ status })
          .expect(200);
      }

      await waitFor(
        async () =>
          prisma.notification.count({
            where: {
              userId: customer.id,
              type: NotificationType.ORDER_STATUS_CHANGED,
            },
          }),
        2,
      );

      const unread = await http()
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(unread.body.data.count).toBe(2);

      const list = await http()
        .get('/api/notifications')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      const types = (list.body.data as Array<{ type: string }>).map(
        (n) => n.type,
      );
      expect(types).toEqual([
        NotificationType.ORDER_STATUS_CHANGED,
        NotificationType.ORDER_STATUS_CHANGED,
      ]);

      // Khách hàng không thấy thông báo của seller.
      const sellerNotifs = await http()
        .get('/api/notifications')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(
        (sellerNotifs.body.data as Array<{ type: string }>).every(
          (n) => n.type === NotificationType.ORDER_NEW,
        ),
      ).toBe(true);
    });
  });
});

/** Event listener ghi thông báo bất đồng bộ: đợi tối đa ~2 giây cho đủ số bản ghi. */
async function waitFor(count: () => Promise<number>, atLeast = 1) {
  for (let i = 0; i < 40; i++) {
    if ((await count()) >= atLeast) {
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Không đợi được đủ ${atLeast} bản ghi`);
}
