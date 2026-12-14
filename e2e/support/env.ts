import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Biến môi trường cho E2E. Thứ tự ưu tiên:
 * 1. Biến đã có sẵn (CI truyền vào).
 * 2. `e2e/.env`.
 * 3. Riêng các biến SEED_*: lấy từ `apps/api/.env`, chính file mà `prisma db seed`
 *    đã dùng, để không phải chép mật khẩu sang chỗ thứ hai.
 * Không có giá trị mặc định cho mật khẩu: thiếu thì báo lỗi rõ ràng.
 */
const ROOT = join(__dirname, '..');

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) {
    return {};
  }
  return parseEnv(readFileSync(path, 'utf8')) as Record<string, string>;
}

const e2eFile = readEnvFile(join(ROOT, '.env'));
const apiFile = readEnvFile(join(ROOT, '..', 'apps', 'api', '.env'));

function value(name: string, fallback?: string): string | undefined {
  const fromApi = name.startsWith('SEED_') ? apiFile[name] : undefined;
  const raw = process.env[name] || e2eFile[name] || fromApi || fallback;
  return raw?.trim() || undefined;
}

function required(name: string): string {
  const v = value(name);
  if (!v) {
    throw new Error(
      `Thiếu biến môi trường ${name}. Đặt trong e2e/.env (xem e2e/.env.example) ` +
        'hoặc apps/api/.env, đúng giá trị đã dùng khi chạy `npx prisma db seed`.',
    );
  }
  return v;
}

export const env = {
  baseUrl: value('E2E_BASE_URL', 'http://localhost:3000')!,
  apiUrl: value('E2E_API_URL', 'http://localhost:4000/api')!,
  get adminEmail() {
    return value('SEED_ADMIN_EMAIL', 'admin@example.com')!;
  },
  get adminPassword() {
    return required('SEED_ADMIN_PASSWORD');
  },
  /** Mật khẩu chung của seller1, seller2 và customer@example.com (seed). */
  get userPassword() {
    return required('SEED_USER_PASSWORD');
  },
};

/** Tài khoản có sẵn từ seed data (doc 08 mục 5). */
export const SEED = {
  seller1: 'seller1@example.com',
  seller2: 'seller2@example.com',
  customer: 'customer@example.com',
} as const;
