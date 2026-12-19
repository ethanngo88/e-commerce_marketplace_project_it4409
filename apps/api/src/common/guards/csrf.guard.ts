import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { AppException, ErrorCode } from '../errors/error-codes';

/** Phương thức chỉ đọc: CORS đã chặn site khác đọc response, không cần kiểm tra thêm. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Hai kiểu body mà form HTML (hoặc `fetch` không preflight) của site khác gửi được
 * nhưng API không dùng. API chỉ nhận JSON, và multipart khi tải ảnh (luôn cần Bearer
 * token, site khác không có).
 */
const FORM_CONTENT_TYPES = new Set([
  'application/x-www-form-urlencoded',
  'text/plain',
]);

/**
 * Chống CSRF (doc 03 mục 8). Mọi API ghi dữ liệu cần Bearer token trong header,
 * trình duyệt không tự gửi kèm; thứ duy nhất trình duyệt tự gửi là cookie refresh
 * token ở `/api/auth/*`. Guard này thêm một lớp bên cạnh cookie `sameSite=lax`
 * (lớp đó không chặn được trang trên subdomain khác cùng domain):
 *
 * 1. Request ghi dữ liệu có `Origin` phải đến từ frontend (`CORS_ORIGIN`) hoặc
 *    chính API (Swagger). `Origin: null` (iframe sandbox, redirect qua site khác)
 *    bị chặn.
 * 2. Không có `Origin` (trình duyệt cũ) thì dựa vào `Sec-Fetch-Site`: `cross-site`
 *    bị chặn.
 * 3. Không có cả hai: request từ server, curl hay test, không mang cookie của
 *    người dùng nào, cho qua.
 * 4. Body dạng form hoặc text bị từ chối (415), để form ẩn trên site khác không
 *    đăng nhập được nạn nhân vào tài khoản của kẻ tấn công (login CSRF).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigins: ReadonlySet<string>;

  constructor(config: ConfigService) {
    const webOrigin = normalizeOrigin(
      config.get<string>('CORS_ORIGIN', 'http://localhost:3000'),
    );
    this.allowedOrigins = new Set(webOrigin ? [webOrigin] : []);
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    if (!this.fromTrustedSite(req)) {
      throw new AppException(
        ErrorCode.CROSS_SITE_REQUEST_REJECTED,
        'Yêu cầu gửi từ trang web khác bị từ chối',
        HttpStatus.FORBIDDEN,
      );
    }

    if (FORM_CONTENT_TYPES.has(mediaType(req))) {
      throw new AppException(
        ErrorCode.UNSUPPORTED_MEDIA_TYPE,
        'API chỉ nhận dữ liệu JSON',
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      );
    }

    return true;
  }

  private fromTrustedSite(req: Request): boolean {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      const normalized = normalizeOrigin(origin);
      return (
        normalized !== null &&
        (this.allowedOrigins.has(normalized) ||
          new URL(normalized).host === req.headers.host)
      );
    }
    return req.headers['sec-fetch-site'] !== 'cross-site';
  }
}

/** `scheme://host[:port]` viết thường, hoặc `null` nếu không phải URL http(s) (kể cả "null"). */
function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function mediaType(req: Request): string {
  return (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
}
