/** Chỉ cho phép sinh tải và tạo dữ liệu trên máy local, không bao giờ trên Supabase hay bản demo. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function requireLocal(name, value) {
  if (!value) throw new Error(`Thiếu biến môi trường ${name}`);
  const { hostname } = new URL(value);
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error(`${name} trỏ tới ${hostname}. Bộ kiểm thử này chỉ chạy với máy local.`);
  }
  return value;
}

export function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Thiếu biến môi trường ${name}`);
  return value;
}
