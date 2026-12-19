import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import {
  AUDIT_LOG_KEY,
  type AuditLogOptions,
} from '../../common/audit/audit-log.decorator';
import type { AuthenticatedRequest } from '../../common/auth/auth-user';
import { buildAuditDetails } from './audit-details';
import { AuditService } from './audit.service';

type RequestWithFile = AuthenticatedRequest & {
  file?: { mimetype?: string; size?: number };
};

/**
 * Ghi nhật ký cho handler gắn `@AuditLog(...)` sau khi handler trả kết quả
 * thành công. Đăng ký sau `ResponseInterceptor` nên nhận kết quả chưa bọc
 * `{ success, data }`, lấy được `id` của đối tượng vừa tạo.
 */
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const options = this.reflector.get<AuditLogOptions | undefined>(
      AUDIT_LOG_KEY,
      context.getHandler(),
    );
    if (!options || context.getType() !== 'http') {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<RequestWithFile>();

    return next.handle().pipe(
      mergeMap(async (result: unknown) => {
        const adminId = request.user?.id;
        if (adminId) {
          await this.audit.record({
            adminId,
            action: options.action,
            targetType: options.targetType,
            targetId: resolveTargetId(options, request, result),
            details: buildAuditDetails({
              ...(request.method === 'GET'
                ? { query: request.query }
                : { body: request.body as unknown }),
              ...(request.file
                ? {
                    file: {
                      mimetype: request.file.mimetype,
                      size: request.file.size,
                    },
                  }
                : {}),
            }),
            ip: request.ip ?? null,
          });
        }
        return result;
      }),
    );
  }
}

function resolveTargetId(
  options: AuditLogOptions,
  request: AuthenticatedRequest,
  result: unknown,
): string | null {
  if (options.targetId) {
    return options.targetId;
  }
  const params = request.params as Record<string, string | undefined>;
  const fromParam = params[options.targetParam ?? 'id'];
  if (fromParam) {
    return fromParam;
  }
  if (result && typeof result === 'object' && 'id' in result) {
    const id = (result as { id: unknown }).id;
    if (typeof id === 'string') {
      return id;
    }
  }
  return null;
}
