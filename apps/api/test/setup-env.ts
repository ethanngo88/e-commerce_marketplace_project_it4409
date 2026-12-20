process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
// Test xóa sạch dữ liệu các bảng: không bao giờ được chạy trên database dùng chung.
if (
  process.env.DATABASE_URL &&
  !['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(
    new URL(process.env.DATABASE_URL).hostname,
  )
) {
  throw new Error(
    'Integration test chỉ chạy trên PostgreSQL local: DATABASE_URL đang trỏ tới máy chủ khác',
  );
}
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5432/marketplace_test';
// Khóa giả chỉ dùng trong test, không phải secret thật.
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ??
  'test-only-jwt-secret-not-used-anywhere-else';
process.env.BCRYPT_ROUNDS = process.env.BCRYPT_ROUNDS ?? '4';
