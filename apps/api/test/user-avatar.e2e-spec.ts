import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import { PrismaService } from '../src/prisma/prisma.service';
import { configureApp } from '../src/setup-app';
import {
  CloudinaryService,
  UploadImageOptions,
  UploadedImageResult,
  validateImageFile,
} from '../src/upload/cloudinary.service';
import {
  cleanCommerceDatabase,
  createTestUser,
  ensureRoles,
  signAccessToken,
} from './helpers/test-db';

/**
 * Cloudinary giả: kiểm tra file bằng đúng hàm của bản thật, ghi lại ảnh tải lên và
 * ảnh bị xóa. Test không gửi ảnh nào lên Cloudinary thật, kể cả khi `.env` có khóa.
 */
class FakeCloudinary {
  uploads: Array<{ folder: string; options: UploadImageOptions }> = [];
  deleted: string[] = [];
  private counter = 0;

  uploadImage(
    file: Express.Multer.File,
    folder: string,
    options: UploadImageOptions = {},
  ): Promise<UploadedImageResult> {
    validateImageFile(file);
    this.counter += 1;
    this.uploads.push({ folder, options });
    const publicId = `${folder}/avatar-${this.counter}`;
    return Promise.resolve({
      url: `https://res.cloudinary.com/test/image/upload/${publicId}.png`,
      publicId,
    });
  }

  deleteImage(publicId: string): Promise<void> {
    this.deleted.push(publicId);
    return Promise.resolve();
  }

  reset() {
    this.uploads = [];
    this.deleted = [];
    this.counter = 0;
  }
}

/** PNG 1x1 hợp lệ (magic bytes PNG). */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);

describe('User avatar API (e2e)', () => {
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
    }
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await cleanCommerceDatabase(prisma);
    await ensureRoles(prisma);
    cloudinary.reset();
  });

  const http = () => request(app.getHttpServer());

  async function newUser(email = 'avatar@test.local') {
    const user = await createTestUser(prisma, {
      email,
      fullName: 'Người Dùng Avatar',
      roles: [Role.CUSTOMER],
    });
    const token = await signAccessToken(jwt, user, [Role.CUSTOMER]);
    return { user, token };
  }

  function upload(token: string, buffer: Buffer, filename = 'avatar.png') {
    return http()
      .post('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', buffer, { filename, contentType: 'image/png' });
  }

  it('uploads a square avatar, replaces it and removes it, cleaning up old images', async () => {
    const { user, token } = await newUser();

    const first = await upload(token, PNG_1X1).expect(200);
    expect(first.body.data).toMatchObject({
      id: user.id,
      avatarUrl:
        'https://res.cloudinary.com/test/image/upload/marketplace/avatars/avatar-1.png',
    });
    expect(cloudinary.uploads[0]).toEqual({
      folder: 'marketplace/avatars',
      options: {
        transformation: [
          { width: 400, height: 400, crop: 'fill', gravity: 'auto' },
        ],
      },
    });
    expect(cloudinary.deleted).toEqual([]);

    const me = await http()
      .get('/api/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(me.body.data.avatarUrl).toBe(first.body.data.avatarUrl);

    // Đổi ảnh: ảnh cũ bị xóa khỏi Cloudinary.
    const second = await upload(token, PNG_1X1).expect(200);
    expect(second.body.data.avatarUrl).toContain('avatar-2');
    expect(cloudinary.deleted).toEqual(['marketplace/avatars/avatar-1']);

    const removed = await http()
      .delete('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(removed.body.data.avatarUrl).toBeNull();
    expect(cloudinary.deleted).toEqual([
      'marketplace/avatars/avatar-1',
      'marketplace/avatars/avatar-2',
    ]);
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(stored.avatarUrl).toBeNull();
    expect(stored.avatarPublicId).toBeNull();

    // Gỡ khi không có avatar: vẫn 200, không xóa gì thêm.
    await http()
      .delete('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(cloudinary.deleted).toHaveLength(2);
  });

  it('rejects files that are not real images, too large or missing', async () => {
    const { user, token } = await newUser();

    const fake = await upload(
      token,
      Buffer.from('MZ this is an executable, not a png', 'utf8'),
      'virus.png',
    ).expect(400);
    expect(fake.body.error.code).toBe('INVALID_FILE');

    const tooBig = Buffer.concat([PNG_1X1, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    const big = await upload(token, tooBig).expect(400);
    expect(big.body.error.code).toBe('INVALID_FILE');

    const missing = await http()
      .post('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(missing.body.error.code).toBe('INVALID_FILE');

    expect(cloudinary.uploads).toHaveLength(0);
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(stored.avatarUrl).toBeNull();
  });

  it('requires login and never accepts an avatar URL in the profile body', async () => {
    const { token } = await newUser();

    await http().post('/api/users/me/avatar').expect(401);
    await http().delete('/api/users/me/avatar').expect(401);

    // Không đặt avatar bằng URL tùy ý qua PATCH /users/me (chống chèn link ngoài).
    const res = await http()
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: 'https://evil.example/x.png' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('keeps each user avatar separate', async () => {
    const a = await newUser('a@test.local');
    const b = await newUser('b@test.local');

    await upload(a.token, PNG_1X1).expect(200);
    await upload(b.token, PNG_1X1).expect(200);
    await http()
      .delete('/api/users/me/avatar')
      .set('Authorization', `Bearer ${b.token}`)
      .expect(200);

    const [storedA, storedB] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: a.user.id } }),
      prisma.user.findUniqueOrThrow({ where: { id: b.user.id } }),
    ]);
    expect(storedA.avatarPublicId).toBe('marketplace/avatars/avatar-1');
    expect(storedB.avatarPublicId).toBeNull();
    expect(cloudinary.deleted).toEqual(['marketplace/avatars/avatar-2']);
  });
});
