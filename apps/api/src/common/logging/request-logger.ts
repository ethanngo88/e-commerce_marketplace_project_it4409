import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../auth/auth-user';

/** Header mang mã định danh của request, dùng để tìm log của một lỗi người dùng báo. */
export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Chỉ nhận mã do proxy gửi khi đúng dạng này: giá trị lạ sẽ làm bẩn log. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** Docker và dịch vụ uptime gọi liên tục; chỉ ghi khi có lỗi. */
const HEALTH_PATH = '/api/health';

export interface RequestWithId extends AuthenticatedRequest {
  requestId?: string;
}

export interface RequestLogEntry {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
  aborted?: true;
}

/**
 * Gắn mã định danh cho mỗi request và ghi một dòng log khi trả lời xong (NFR-14).
 *
 * Chỉ ghi đường dẫn, không ghi query string, body hay header: URL return/IPN của
 * VNPay mang chữ ký và số tiền, body đăng nhập mang mật khẩu, header mang token.
 */
export function createRequestLogger(
  logger: Pick<Logger, 'log' | 'warn' | 'error'> = new Logger('HTTP'),
) {
  return (req: RequestWithId, res: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    const requestId = resolveRequestId(req.headers['x-request-id']);
    const path = req.originalUrl.split('?', 1)[0];

    req.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);

    // `close` chạy đúng một lần, kể cả khi client ngắt kết nối giữa chừng.
    res.once('close', () => {
      const entry: RequestLogEntry = {
        requestId,
        method: req.method,
        path,
        status: res.statusCode,
        durationMs: elapsedMs(startedAt),
      };
      if (req.user) {
        entry.userId = req.user.id;
      }
      if (!res.writableFinished) {
        entry.aborted = true;
      }

      if (entry.status >= 500) {
        logger.error(entry);
      } else if (entry.status >= 400 || entry.aborted) {
        logger.warn(entry);
      } else if (path !== HEALTH_PATH) {
        logger.log(entry);
      }
    });

    next();
  };
}

function resolveRequestId(header: string | string[] | undefined): string {
  return typeof header === 'string' && SAFE_REQUEST_ID.test(header)
    ? header
    : randomUUID();
}

function elapsedMs(startedAt: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10;
}
