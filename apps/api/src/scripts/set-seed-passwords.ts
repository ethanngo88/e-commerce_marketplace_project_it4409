/**
 * Đổi mật khẩu của các tài khoản do seed tạo theo `SEED_ADMIN_PASSWORD` và
 * `SEED_USER_PASSWORD` trong `apps/api/.env` (docs/09 mục 5.3).
 *
 * Chạy lại seed không làm được việc này vì seed giữ nguyên tài khoản đã có. Mọi phiên đang
 * đăng nhập của các tài khoản này bị đăng xuất. Tài khoản không tồn tại thì bỏ qua.
 *
 *   npm run seed:passwords                                                    # có Node.js
 *   docker compose -f docker-compose.supabase.yml run --rm --build passwords  # chỉ có Docker
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { PrismaClient } from '../generated/prisma/client';
import {
  bcryptRounds,
  requireEnv,
  requirePassword,
  SEED_USER_EMAILS,
} from './seed-env';

async function main(): Promise<void> {
  const rounds = bcryptRounds();
  const adminPassword = requirePassword('SEED_ADMIN_PASSWORD', {
    allowSample: false,
  });
  const userPassword = requirePassword('SEED_USER_PASSWORD', {
    allowSample: false,
  });
  const accounts = [
    { email: requireEnv('SEED_ADMIN_EMAIL'), password: adminPassword },
    ...SEED_USER_EMAILS.map((email) => ({ email, password: userPassword })),
  ];

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: requireEnv('DATABASE_URL') }),
  });
  try {
    for (const { email, password } of accounts) {
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (!user) {
        console.log(`  bỏ qua  ${email} (không có tài khoản này)`);
        continue;
      }
      const passwordHash = await bcrypt.hash(password, rounds);
      await prisma.$transaction([
        prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
        prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
      ]);
      console.log(`  đã đổi  ${email}`);
    }
  } finally {
    await prisma.$disconnect();
  }
  console.log(
    'Xong. Các phiên đăng nhập cũ của những tài khoản này đã bị hủy.',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
