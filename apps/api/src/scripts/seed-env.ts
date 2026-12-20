import { isIP } from 'node:net';

/** Mật khẩu ghi sẵn trong `.env.example`. Repo công khai nên ai cũng biết giá trị này. */
export const PUBLIC_SAMPLE_PASSWORD = 'ChangeMe123!';

/** Các tài khoản mẫu dùng chung `SEED_USER_PASSWORD` (prisma/seed-data.ts). */
export const SEED_USER_EMAILS = [
  'seller1@example.com',
  'seller2@example.com',
  'customer@example.com',
] as const;

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Thiếu biến môi trường ${name}. Xem apps/api/.env.example và docs/09_Deployment_Guide.md mục 3.`,
    );
  }
  return value;
}

/** Cùng quy tắc mật khẩu với API đăng ký (doc 05 mục 3), để đăng nhập được qua giao diện. */
export function requirePassword(
  name: string,
  { allowSample }: { allowSample: boolean },
): string {
  const value = requireEnv(name);
  const valid =
    value.length >= 8 &&
    value.length <= 72 &&
    /[A-Za-z]/.test(value) &&
    /\d/.test(value);
  if (!valid) {
    throw new Error(
      `${name} phải dài 8–72 ký tự, có ít nhất một chữ cái và một chữ số.`,
    );
  }
  if (!allowSample && value === PUBLIC_SAMPLE_PASSWORD) {
    throw new Error(
      `${name} đang là mật khẩu mẫu trong .env.example, ai xem repo cũng biết. Đặt mật khẩu khác trong apps/api/.env rồi chạy lại.`,
    );
  }
  return value;
}

export function bcryptRounds(): number {
  const rounds = Number(process.env.BCRYPT_ROUNDS?.trim() || 10);
  if (!Number.isInteger(rounds) || rounds < 4) {
    throw new Error('BCRYPT_ROUNDS phải là số nguyên ≥ 4.');
  }
  return rounds;
}

/**
 * Database nằm ngoài máy này (ví dụ Supabase). Host không có dấu chấm là máy local hoặc
 * tên service Docker; địa chỉ IP thường là máy chủ Docker hoặc mạng nội bộ.
 */
export function isRemoteDatabase(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return (
    host.includes('.') && isIP(host) === 0 && !/\.(internal|local)$/.test(host)
  );
}
