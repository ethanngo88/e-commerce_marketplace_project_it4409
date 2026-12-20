import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AuditAction } from '../src/common/audit/audit-log.decorator';
import { Role } from '../src/common/auth/auth-user';
import { NotificationType } from '../src/common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  SellerOrderStatus,
  SellerStatus,
  UserStatus,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { configureApp } from '../src/setup-app';
import {
  CloudinaryService,
  validateImageFile,
} from '../src/upload/cloudinary.service';
import {
  cleanCommerceDatabase,
  createTestSellerWithStore,
  createTestUser,
  ensureRoles,
  signAccessToken,
} from './helpers/test-db';

/**
 * Công cụ quản trị: nhật ký thao tác, thông báo hệ thống, banner trang chủ và
 * xuất báo cáo CSV, chạy trên PostgreSQL thật. Cloudinary được thay bằng bản giả
 * (vẫn kiểm tra file như bản thật) để không tải ảnh lên tài khoản thật.
 */

/** Ảnh PNG 1x1 hợp lệ để qua bước kiểm tra magic bytes. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

class FakeCloudinary {
  private counter = 0;
  readonly deleted: string[] = [];

  uploadImage(file: Express.Multer.File, folder: string) {
    validateImageFile(file);
    this.counter += 1;
    const publicId = `${folder}/banner-${this.counter}`;
    return Promise.resolve({
      url: `https://res.cloudinary.com/demo/image/upload/${publicId}.png`,
      publicId,
    });
  }

  deleteImage(publicId: string) {
    this.deleted.push(publicId);
    return Promise.resolve();
  }

  reset() {
    this.counter = 0;
    this.deleted.length = 0;
  }
}

interface BannerBody {
  id: string;
  title: string;
  linkUrl: string;
  sortOrder: number;
  isActive: boolean;
  imageUrl: string | null;
}

describe('Admin tools API Real-DB Integration (e2e)', () => {
  jest.setTimeout(60_000);

  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const cloudinary = new FakeCloudinary();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CloudinaryService)
      .useValue(cloudinary)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (prisma) {
      await cleanCommerceDatabase(prisma);
      await prisma.banner.deleteMany();
    }
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await cleanCommerceDatabase(prisma);
    await prisma.banner.deleteMany();
    await ensureRoles(prisma);
    cloudinary.reset();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newAdmin(email = 'admin@test.local') {
    const user = await createTestUser(prisma, {
      email,
      fullName: 'Quản trị viên',
      roles: [Role.ADMIN],
    });
    return { user, token: await signAccessToken(jwt, user, [Role.ADMIN]) };
  }

  async function newCustomer(email: string, fullName = 'Khách Hàng') {
    const user = await createTestUser(prisma, {
      email,
      fullName,
      roles: [Role.CUSTOMER],
    });
    return { user, token: await signAccessToken(jwt, user, [Role.CUSTOMER]) };
  }

  // ===========================================================================
  // Nhật ký thao tác
  // ===========================================================================

  describe('Audit log', () => {
    it('should record a successful admin action with its target and body', async () => {
      const admin = await newAdmin();
      const customer = await newCustomer('khach@test.local');

      await http()
        .patch(`/api/admin/users/${customer.user.id}/status`)
        .set(auth(admin.token))
        .send({ status: UserStatus.BANNED })
        .expect(200);

      const logs = await prisma.adminAuditLog.findMany();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        adminId: admin.user.id,
        action: AuditAction.USER_STATUS_UPDATED,
        targetType: 'USER',
        targetId: customer.user.id,
        details: { body: { status: 'BANNED' } },
      });
      expect(logs[0].ip).toBeTruthy();

      const res = await http()
        .get('/api/admin/audit-logs')
        .query({ action: AuditAction.USER_STATUS_UPDATED })
        .set(auth(admin.token))
        .expect(200);
      const body = res.body as {
        data: Array<{ targetId: string; admin: { email: string } }>;
        meta: { total: number };
      };
      expect(body.meta.total).toBe(1);
      expect(body.data[0]).toMatchObject({
        targetId: customer.user.id,
        admin: { email: 'admin@test.local' },
      });
    });

    it('should not record failed actions', async () => {
      const admin = await newAdmin();

      // Tự khóa chính mình bị từ chối: không có dòng nhật ký nào.
      await http()
        .patch(`/api/admin/users/${admin.user.id}/status`)
        .set(auth(admin.token))
        .send({ status: UserStatus.BANNED })
        .expect(400);

      expect(await prisma.adminAuditLog.count()).toBe(0);
    });

    it('should record the id of a created record and approval of a seller', async () => {
      const admin = await newAdmin();
      const pending = await createTestSellerWithStore(prisma, {
        email: 'pending@test.local',
        storeName: 'Shop Chờ',
        storeSlug: 'shop-cho',
        status: SellerStatus.PENDING,
      });

      await http()
        .patch(`/api/admin/sellers/${pending.seller.id}/status`)
        .set(auth(admin.token))
        .send({ status: SellerStatus.APPROVED })
        .expect(200);

      const created = await http()
        .post('/api/admin/banners')
        .set(auth(admin.token))
        .send({ title: 'Sale', ctaLabel: 'Mua', linkUrl: '/products' })
        .expect(201);

      const logs = await prisma.adminAuditLog.findMany({
        orderBy: { createdAt: 'asc' },
      });
      expect(logs.map((log) => [log.action, log.targetId])).toEqual([
        [AuditAction.SELLER_STATUS_UPDATED, pending.seller.id],
        [
          AuditAction.BANNER_CREATED,
          (created.body as { data: BannerBody }).data.id,
        ],
      ]);
    });

    it('should validate filters and reject non-admins', async () => {
      const admin = await newAdmin();
      const customer = await newCustomer('khach@test.local');

      await http()
        .get('/api/admin/audit-logs')
        .set(auth(customer.token))
        .expect(403);
      await http()
        .get('/api/admin/audit-logs')
        .query({ action: 'DROP TABLE' })
        .set(auth(admin.token))
        .expect(400);
      await http()
        .get('/api/admin/audit-logs')
        .query({ from: '2026-12-10', to: '2026-12-01' })
        .set(auth(admin.token))
        .expect(400);
    });
  });

  // ===========================================================================
  // Thông báo hệ thống
  // ===========================================================================

  describe('Announcements', () => {
    async function seedAudience() {
      const customer = await newCustomer('khach@test.local');
      const banned = await newCustomer('bikhoa@test.local');
      await prisma.user.update({
        where: { id: banned.user.id },
        data: { status: UserStatus.BANNED },
      });
      const approved = await createTestSellerWithStore(prisma, {
        email: 'seller@test.local',
        storeName: 'Shop An',
        storeSlug: 'shop-an',
      });
      const pending = await createTestSellerWithStore(prisma, {
        email: 'pending@test.local',
        storeName: 'Shop Chờ',
        storeSlug: 'shop-cho',
        status: SellerStatus.PENDING,
      });
      return { customer, banned, approved, pending };
    }

    async function recipientsOf(announcementId: string): Promise<string[]> {
      const rows = await prisma.notification.findMany({
        where: {
          type: NotificationType.SYSTEM_ANNOUNCEMENT,
          data: { path: ['announcementId'], equals: announcementId },
        },
        select: { userId: true },
      });
      return rows.map((row) => row.userId).sort();
    }

    it('should notify the chosen audience only, never banned users or admins', async () => {
      const admin = await newAdmin();
      const people = await seedAudience();

      const send = async (audience: string) => {
        const res = await http()
          .post('/api/admin/announcements')
          .set(auth(admin.token))
          .send({
            title: 'Bảo trì hệ thống',
            body: 'Hệ thống bảo trì 23:00 – 23:30 tối nay.',
            audience,
            link: '/products?sort=newest',
          })
          .expect(201);
        return (res.body as { data: { id: string; recipientCount: number } })
          .data;
      };

      const all = await send('ALL');
      expect(all.recipientCount).toBe(3);
      expect(await recipientsOf(all.id)).toEqual(
        [
          people.customer.user.id,
          people.approved.user.id,
          people.pending.user.id,
        ].sort(),
      );

      const sellers = await send('SELLERS');
      expect(await recipientsOf(sellers.id)).toEqual([people.approved.user.id]);

      const customers = await send('CUSTOMERS');
      expect(await recipientsOf(customers.id)).toEqual(
        [people.customer.user.id, people.pending.user.id].sort(),
      );

      // Người nhận thấy thông báo trong danh sách của mình, kèm đường dẫn.
      const inbox = await http()
        .get('/api/notifications')
        .set(auth(people.customer.token))
        .expect(200);
      const items = (
        inbox.body as { data: Array<{ type: string; data: unknown }> }
      ).data;
      expect(items[0]).toMatchObject({
        type: NotificationType.SYSTEM_ANNOUNCEMENT,
        data: { link: '/products?sort=newest' },
      });

      const history = await http()
        .get('/api/admin/announcements')
        .set(auth(admin.token))
        .expect(200);
      expect((history.body as { meta: { total: number } }).meta.total).toBe(3);
      expect(
        await prisma.adminAuditLog.count({
          where: { action: AuditAction.ANNOUNCEMENT_SENT, targetId: all.id },
        }),
      ).toBe(1);
    });

    it.each([
      ['//evil.example/phish', 'protocol-relative URL'],
      ['/\\evil.example', 'backslash trick'],
      ['https://evil.example', 'absolute URL'],
      ['javascript:alert(1)', 'javascript: URL'],
    ])('should reject link %j (%s)', async (link) => {
      const admin = await newAdmin();
      await newCustomer('khach@test.local');

      await http()
        .post('/api/admin/announcements')
        .set(auth(admin.token))
        .send({ title: 'x', body: 'y', audience: 'ALL', link })
        .expect(400);
      expect(await prisma.announcement.count()).toBe(0);
    });

    it('should answer 409 when nobody is in the audience', async () => {
      const admin = await newAdmin();
      await newCustomer('khach@test.local');

      const res = await http()
        .post('/api/admin/announcements')
        .set(auth(admin.token))
        .send({ title: 'x', body: 'y', audience: 'SELLERS' })
        .expect(409);
      expect((res.body as { error: { code: string } }).error.code).toBe(
        'NO_RECIPIENTS',
      );
    });
  });

  // ===========================================================================
  // Banner trang chủ
  // ===========================================================================

  describe('Banners', () => {
    async function createBanner(token: string, body: Record<string, unknown>) {
      const res = await http()
        .post('/api/admin/banners')
        .set(auth(token))
        .send({ ctaLabel: 'Xem ngay', linkUrl: '/products', ...body })
        .expect(201);
      return (res.body as { data: BannerBody }).data;
    }

    it('should show only active banners inside their window, in order', async () => {
      const admin = await newAdmin();
      const hour = 60 * 60 * 1000;
      const first = await createBanner(admin.token, { title: 'Một' });
      const second = await createBanner(admin.token, { title: 'Hai' });
      await createBanner(admin.token, { title: 'Tắt', isActive: false });
      await createBanner(admin.token, {
        title: 'Chưa tới',
        startsAt: new Date(Date.now() + hour).toISOString(),
      });
      await createBanner(admin.token, {
        title: 'Hết hạn',
        startsAt: new Date(Date.now() - 2 * hour).toISOString(),
        endsAt: new Date(Date.now() - hour).toISOString(),
      });

      const titles = async () => {
        const res = await http().get('/api/banners').expect(200);
        return (res.body as { data: BannerBody[] }).data.map((b) => b.title);
      };
      expect(await titles()).toEqual(['Một', 'Hai']);

      const all = await http()
        .get('/api/admin/banners')
        .set(auth(admin.token))
        .expect(200);
      const ids = (all.body as { data: BannerBody[] }).data.map((b) => b.id);
      ids.splice(0, 2, second.id, first.id);
      await http()
        .put('/api/admin/banners/order')
        .set(auth(admin.token))
        .send({ ids })
        .expect(200);
      expect(await titles()).toEqual(['Hai', 'Một']);

      await http()
        .patch(`/api/admin/banners/${second.id}`)
        .set(auth(admin.token))
        .send({ isActive: false })
        .expect(200);
      expect(await titles()).toEqual(['Một']);

      await http()
        .delete(`/api/admin/banners/${first.id}`)
        .set(auth(admin.token))
        .expect(204);
      expect(await titles()).toEqual([]);
    });

    it('should validate links, time windows and the full id list', async () => {
      const admin = await newAdmin();
      const banner = await createBanner(admin.token, { title: 'Một' });

      for (const linkUrl of [
        'https://evil.example',
        '//evil.example',
        '/\\evil.example',
        'javascript:alert(1)',
        '/products with space',
      ]) {
        await http()
          .post('/api/admin/banners')
          .set(auth(admin.token))
          .send({ title: 'x', ctaLabel: 'y', linkUrl })
          .expect(400);
      }

      await http()
        .patch(`/api/admin/banners/${banner.id}`)
        .set(auth(admin.token))
        .send({
          startsAt: '2026-12-20T00:00:00Z',
          endsAt: '2026-12-19T00:00:00Z',
        })
        .expect(400);
      await http()
        .patch(`/api/admin/banners/${banner.id}`)
        .set(auth(admin.token))
        .send({ title: null })
        .expect(400);
      await http()
        .put('/api/admin/banners/order')
        .set(auth(admin.token))
        .send({ ids: ['00000000-0000-4000-8000-000000000000'] })
        .expect(400);
      await http()
        .patch('/api/admin/banners/00000000-0000-4000-8000-000000000000')
        .set(auth(admin.token))
        .send({ title: 'x' })
        .expect(404);
    });

    it('should keep banner management admin-only', async () => {
      const customer = await newCustomer('khach@test.local');
      await http().get('/api/admin/banners').expect(401);
      await http()
        .post('/api/admin/banners')
        .set(auth(customer.token))
        .send({ title: 'x', ctaLabel: 'y', linkUrl: '/' })
        .expect(403);
    });

    it('should upload, replace and remove the background image', async () => {
      const admin = await newAdmin();
      const banner = await createBanner(admin.token, { title: 'Ảnh' });

      const upload = () =>
        http()
          .post(`/api/admin/banners/${banner.id}/image`)
          .set(auth(admin.token))
          .attach('file', PNG_1X1, {
            filename: 'banner.png',
            contentType: 'image/png',
          });

      const first = await upload().expect(200);
      expect((first.body as { data: BannerBody }).data.imageUrl).toContain(
        'marketplace/banners/banner-1',
      );
      await upload().expect(200);
      expect(cloudinary.deleted).toEqual(['marketplace/banners/banner-1']);

      // Không phải ảnh thật: bị từ chối, ảnh đang dùng giữ nguyên.
      await http()
        .post(`/api/admin/banners/${banner.id}/image`)
        .set(auth(admin.token))
        .attach('file', Buffer.from('MZ not an image at all'), {
          filename: 'evil.png',
          contentType: 'image/png',
        })
        .expect(400);

      const removed = await http()
        .delete(`/api/admin/banners/${banner.id}/image`)
        .set(auth(admin.token))
        .expect(200);
      expect((removed.body as { data: BannerBody }).data.imageUrl).toBeNull();
      expect(cloudinary.deleted).toEqual([
        'marketplace/banners/banner-1',
        'marketplace/banners/banner-2',
      ]);

      const actions = await prisma.adminAuditLog.findMany({
        where: { targetId: banner.id },
        orderBy: { createdAt: 'asc' },
        select: { action: true, details: true },
      });
      expect(actions.map((a) => a.action)).toEqual([
        AuditAction.BANNER_CREATED,
        AuditAction.BANNER_IMAGE_UPDATED,
        AuditAction.BANNER_IMAGE_UPDATED,
        AuditAction.BANNER_IMAGE_REMOVED,
      ]);
      expect(actions[1].details).toEqual({
        file: { mimetype: 'image/png', size: PNG_1X1.length },
      });
    });
  });

  // ===========================================================================
  // Xuất báo cáo CSV
  // ===========================================================================

  describe('CSV reports', () => {
    async function seedOrders() {
      const seller = await createTestSellerWithStore(prisma, {
        email: 'seller@test.local',
        storeName: 'Shop An',
        storeSlug: 'shop-an',
      });
      // Tên bắt đầu bằng "=" để kiểm tra chống chèn công thức vào Excel.
      const customer = await newCustomer(
        'khach@test.local',
        '=HYPERLINK("http://evil.example","Bấm")',
      );

      const order = (code: string, createdAt: Date, completed: boolean) =>
        prisma.order.create({
          data: {
            code,
            customerId: customer.user.id,
            status: completed ? OrderStatus.COMPLETED : OrderStatus.PROCESSING,
            paymentMethod: PaymentMethod.COD,
            shippingName: 'Nguyễn Văn Khách',
            shippingPhone: '0901234567',
            shippingAddress: '12 Tạ Quang Bửu, Hà Nội',
            subtotal: 200000,
            shippingFee: 30000,
            platformDiscount: 10000,
            total: 220000,
            createdAt,
            sellerOrders: {
              create: {
                code: `${code}-1`,
                storeId: seller.store.id,
                status: completed
                  ? SellerOrderStatus.COMPLETED
                  : SellerOrderStatus.PENDING,
                subtotal: 200000,
                shippingFee: 30000,
                platformDiscount: 10000,
                total: 220000,
                createdAt,
                completedAt: completed
                  ? new Date(createdAt.getTime() + 60 * 60 * 1000)
                  : null,
              },
            },
          },
        });

      await order('ORD-A', new Date('2026-12-01T08:00:00Z'), true);
      // Đặt 23:30 ngày 30/11, hoàn tất 00:30 ngày 01/12 giờ Việt Nam (17:30 UTC ngày 30/11).
      await order('ORD-N', new Date('2026-11-30T16:30:00Z'), true);
      await order('ORD-B', new Date('2026-12-01T09:00:00Z'), true);
      await order('ORD-C', new Date('2026-12-03T10:00:00Z'), false);
      await order('ORD-OLD', new Date('2026-10-01T10:00:00Z'), true);
    }

    it('should export seller orders of the range as CSV and log the export', async () => {
      const admin = await newAdmin();
      await seedOrders();

      const res = await http()
        .get('/api/admin/reports/orders.csv')
        .query({ from: '2026-12-01', to: '2026-12-03' })
        .set(auth(admin.token))
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="don-hang_2026-12-01_2026-12-03.csv"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      const text = (res.body as Buffer).toString('utf8');
      expect(text.startsWith('\uFEFF')).toBe(true);
      const lines = text.slice(1).trimEnd().split('\r\n');
      expect(lines).toHaveLength(4);
      expect(lines.slice(1).map((line) => line.split(',')[0])).toEqual([
        '"ORD-A-1"',
        '"ORD-B-1"',
        '"ORD-C-1"',
      ]);
      expect(lines[1]).toContain(
        '"\'=HYPERLINK(""http://evil.example"",""Bấm"")"',
      );

      const filtered = await http()
        .get('/api/admin/reports/orders.csv')
        .query({ from: '2026-12-01', to: '2026-12-03', status: 'PENDING' })
        .set(auth(admin.token))
        .expect(200);
      expect(filtered.text.trimEnd().split('\r\n')).toHaveLength(2);

      const log = await prisma.adminAuditLog.findFirst({
        where: { action: AuditAction.REPORT_EXPORTED },
        orderBy: { createdAt: 'asc' },
      });
      expect(log).toMatchObject({
        targetType: 'REPORT',
        targetId: 'orders',
        details: { query: { from: '2026-12-01', to: '2026-12-03' } },
      });
    });

    it('should export daily revenue with empty days and a total row', async () => {
      const admin = await newAdmin();
      await seedOrders();

      const res = await http()
        .get('/api/admin/reports/revenue.csv')
        .query({ from: '2026-12-01', to: '2026-12-03' })
        .set(auth(admin.token))
        .expect(200);

      expect(
        res.text
          .replace(/^\uFEFF/, '')
          .trimEnd()
          .split('\r\n'),
      ).toEqual([
        '"Ngày","Số kiện hoàn tất","Doanh thu (VND)","Giảm giá sàn (VND)","Giảm giá shop (VND)"',
        '"2026-12-01",3,690000,30000,0',
        '"2026-12-02",0,0,0,0',
        '"2026-12-03",0,0,0,0',
        '"Tổng",3,690000,30000,0',
      ]);
    });

    it('should reject bad ranges and non-admins', async () => {
      const admin = await newAdmin();
      const customer = await newCustomer('khach@test.local');

      await http()
        .get('/api/admin/reports/orders.csv')
        .query({ from: '2025-01-01', to: '2026-12-31' })
        .set(auth(admin.token))
        .expect(400);
      await http()
        .get('/api/admin/reports/revenue.csv')
        .query({ from: 'not-a-date' })
        .set(auth(admin.token))
        .expect(400);
      await http()
        .get('/api/admin/reports/orders.csv')
        .query({ status: 'WHATEVER' })
        .set(auth(admin.token))
        .expect(400);
      await http()
        .get('/api/admin/reports/revenue.csv')
        .set(auth(customer.token))
        .expect(403);

      expect(await prisma.adminAuditLog.count()).toBe(0);
    });
  });
});
