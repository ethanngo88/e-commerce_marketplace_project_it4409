import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

export const VISITOR_IP_HEADER = 'x-visitor-ip';
export const PROXY_SECRET_HEADER = 'x-proxy-secret';

/**
 * Nhận IP của khách do web chuyển tới (docs/09 mục 6.6).
 *
 * Khi web và API là hai dịch vụ công khai riêng (Render), mọi request qua web đến API từ
 * IP của máy chủ web, nên giới hạn tần suất sẽ tính chung cho tất cả khách. Số tầng proxy
 * ở giữa không biết trước, `TRUST_PROXY_HOPS` không dùng được. Thay vào đó web gửi IP của
 * khách kèm `PROXY_SHARED_SECRET`; chỉ request có đúng khóa này mới được tin.
 *
 * Hai header luôn bị gỡ khỏi request, để khóa không lọt vào log hay bước xử lý nào sau đó.
 */
export function visitorIpFromProxy(secret: string | undefined) {
  const expected = secret ? Buffer.from(secret) : null;

  return (req: Request, _res: Response, next: NextFunction): void => {
    const given = req.headers[PROXY_SECRET_HEADER];
    const ip = req.headers[VISITOR_IP_HEADER];
    delete req.headers[PROXY_SECRET_HEADER];
    delete req.headers[VISITOR_IP_HEADER];

    if (
      expected &&
      typeof given === 'string' &&
      typeof ip === 'string' &&
      isIP(ip) !== 0 &&
      sameSecret(Buffer.from(given), expected)
    ) {
      // `req.ip` của Express là getter trên prototype; gắn thuộc tính riêng để thay thế.
      Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    }
    next();
  };
}

function sameSecret(given: Buffer, expected: Buffer): boolean {
  return given.length === expected.length && timingSafeEqual(given, expected);
}
