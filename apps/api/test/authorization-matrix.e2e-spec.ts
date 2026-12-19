import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import { PrismaService } from '../src/prisma/prisma.service';
import { configureApp } from '../src/setup-app';
import {
  cleanCommerceDatabase,
  createTestUser,
  ensureRoles,
} from './helpers/test-db';

/**
 * Ma trận phân quyền (doc 19 mục 6): đọc mọi route từ tài liệu OpenAPI rồi gọi bằng
 * khách, Customer và Seller. Endpoint mới quên gắn `@Roles` hoặc vô tình gắn
 * `@Public` sẽ làm test này thất bại mà không cần ai viết thêm test.
 */

/** Toàn bộ endpoint không cần đăng nhập. Thêm vào đây là một quyết định có chủ ý. */
const PUBLIC_ROUTES = [
  'GET /api/banners',
  'GET /api/categories',
  'GET /api/categories/{slug}',
  'GET /api/health',
  'GET /api/payments/vnpay/ipn',
  'GET /api/payments/vnpay/return',
  'GET /api/products',
  'GET /api/products/{productId}/reviews',
  'GET /api/products/{slug}',
  'GET /api/stores/{slug}',
  'POST /api/auth/login',
  // Xác thực bằng cookie refresh chứ không bằng access token; tự trả 401 khi thiếu.
  'POST /api/auth/refresh',
  'POST /api/auth/register',
];

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type Method = (typeof METHODS)[number];
interface Route {
  method: Method;
  path: string;
  label: string;
}

describe('Authorization matrix (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let routes: Route[];
  let customerToken: string;
  let sellerToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    routes = Object.entries(document.paths).flatMap(([path, item]) =>
      METHODS.filter((method) => item[method]).map((method) => ({
        method,
        path,
        label: `${method.toUpperCase()} ${path}`,
      })),
    );

    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);
    await cleanCommerceDatabase(prisma);
    await ensureRoles(prisma);
    const sign = async (email: string, roles: Role[]) => {
      const user = await createTestUser(prisma, { email, roles });
      return jwt.sign({ sub: user.id, email, roles });
    };
    customerToken = await sign('customer@test.local', [Role.CUSTOMER]);
    sellerToken = await sign('seller@test.local', [Role.CUSTOMER, Role.SELLER]);
  });

  afterAll(async () => {
    await cleanCommerceDatabase(prisma);
    await app.close();
  });

  async function statusOf(route: Route, token?: string): Promise<number> {
    const url = route.path.replace(
      /\{[^}]+\}/g,
      '00000000-0000-4000-8000-000000000000',
    );
    const req = request(app.getHttpServer())[route.method](url);
    if (token) void req.set('Authorization', `Bearer ${token}`);
    return (await (route.method === 'get' ? req : req.send({}))).status;
  }

  /** Các route trả về mã khác `expected`, kèm mã thực tế. */
  async function violations(list: Route[], expected: number, token?: string) {
    const result: string[] = [];
    for (const route of list) {
      const status = await statusOf(route, token);
      if (status !== expected) result.push(`${route.label} -> ${status}`);
    }
    return result;
  }

  it('should find the whole API in the OpenAPI document', () => {
    expect(routes.length).toBeGreaterThanOrEqual(135);
    expect(routes.map((route) => route.label)).toEqual(
      expect.arrayContaining(PUBLIC_ROUTES),
    );
  });

  it('should answer 401 without a token on every route that is not listed as public', async () => {
    const protectedRoutes = routes.filter(
      (route) => !PUBLIC_ROUTES.includes(route.label),
    );

    expect(await violations(protectedRoutes, 401)).toEqual([]);
  });

  it('should answer 403 to customers and sellers on every /api/admin route', async () => {
    const adminRoutes = routes.filter((r) => r.path.startsWith('/api/admin/'));

    expect(adminRoutes.length).toBeGreaterThanOrEqual(41);
    expect(await violations(adminRoutes, 403, customerToken)).toEqual([]);
    expect(await violations(adminRoutes, 403, sellerToken)).toEqual([]);
  });

  it('should answer 403 to customers on every /api/seller route', async () => {
    const sellerRoutes = routes.filter((r) =>
      r.path.startsWith('/api/seller/'),
    );

    expect(sellerRoutes.length).toBeGreaterThanOrEqual(30);
    expect(await violations(sellerRoutes, 403, customerToken)).toEqual([]);
  });
});
