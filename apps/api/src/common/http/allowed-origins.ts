import { ConfigService } from '@nestjs/config';

/**
 * Các địa chỉ của web trong `CORS_ORIGIN`, cách nhau bằng dấu phẩy khi web có nhiều địa
 * chỉ (tên miền riêng và địa chỉ của Render). Phần tử không phải URL http(s) bị bỏ qua.
 */
export function allowedOrigins(config: ConfigService): string[] {
  return config
    .get<string>('CORS_ORIGIN', 'http://localhost:3000')
    .split(',')
    .map(normalizeOrigin)
    .filter((origin) => origin !== null);
}

/** `scheme://host[:port]` viết thường, hoặc `null` nếu không phải URL http(s) (kể cả "null"). */
export function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.origin
      : null;
  } catch {
    return null;
  }
}
