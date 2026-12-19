import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import {
  AuditAction,
  AuditLogOptions,
  AuditTarget,
} from '../../common/audit/audit-log.decorator';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { AuditService } from './audit.service';

describe('AdminAuditInterceptor', () => {
  const record = jest.fn<Promise<void>, [unknown]>();
  const audit = { record } as unknown as AuditService;
  let options: AuditLogOptions | undefined;
  const reflector = {
    get: jest.fn(() => options),
  } as unknown as Reflector;
  const interceptor = new AdminAuditInterceptor(reflector, audit);

  function contextFor(request: Record<string, unknown>): ExecutionContext {
    return {
      getType: () => 'http',
      getHandler: () => () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  const handler = (value: unknown): CallHandler => ({
    handle: () => of(value),
  });

  beforeEach(() => {
    record.mockReset().mockResolvedValue(undefined);
    options = {
      action: AuditAction.USER_STATUS_UPDATED,
      targetType: AuditTarget.USER,
    };
  });

  it('should record the admin, route param id, body and ip after success', async () => {
    const result = { id: 'user-2', status: 'BANNED' };
    const output = await lastValueFrom(
      interceptor.intercept(
        contextFor({
          method: 'PATCH',
          user: { id: 'admin-1' },
          params: { id: 'user-2' },
          body: { status: 'BANNED', reason: 'spam' },
          ip: '203.0.113.7',
        }),
        handler(result),
      ),
    );

    expect(output).toBe(result);
    expect(record).toHaveBeenCalledWith({
      adminId: 'admin-1',
      action: AuditAction.USER_STATUS_UPDATED,
      targetType: AuditTarget.USER,
      targetId: 'user-2',
      details: { body: { status: 'BANNED', reason: 'spam' } },
      ip: '203.0.113.7',
    });
  });

  it('should take the id of a created record from the result', async () => {
    options = {
      action: AuditAction.BANNER_CREATED,
      targetType: AuditTarget.BANNER,
    };
    await lastValueFrom(
      interceptor.intercept(
        contextFor({
          method: 'POST',
          user: { id: 'admin-1' },
          params: {},
          body: { title: 'Sale' },
        }),
        handler({ id: 'banner-9' }),
      ),
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ targetId: 'banner-9' }),
    );
  });

  it('should record the query string for GET exports and a fixed target id', async () => {
    options = {
      action: AuditAction.REPORT_EXPORTED,
      targetType: AuditTarget.REPORT,
      targetId: 'orders',
    };
    await lastValueFrom(
      interceptor.intercept(
        contextFor({
          method: 'GET',
          user: { id: 'admin-1' },
          params: {},
          query: { from: '2026-12-01', to: '2026-12-18' },
        }),
        handler('csv'),
      ),
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: 'orders',
        details: { query: { from: '2026-12-01', to: '2026-12-18' } },
      }),
    );
  });

  it('should record only the type and size of an uploaded file', async () => {
    await lastValueFrom(
      interceptor.intercept(
        contextFor({
          method: 'POST',
          user: { id: 'admin-1' },
          params: { id: 'banner-1' },
          body: {},
          file: { mimetype: 'image/png', size: 1234, buffer: Buffer.from('x') },
        }),
        handler({ id: 'banner-1' }),
      ),
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { file: { mimetype: 'image/png', size: 1234 } },
      }),
    );
  });

  it('should not record when the handler fails', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(
          contextFor({ method: 'PATCH', user: { id: 'admin-1' }, params: {} }),
          { handle: () => throwError(() => new Error('boom')) },
        ),
      ),
    ).rejects.toThrow('boom');
    expect(record).not.toHaveBeenCalled();
  });

  it('should pass through handlers without @AuditLog', async () => {
    options = undefined;
    await lastValueFrom(
      interceptor.intercept(
        contextFor({ method: 'GET', user: { id: 'admin-1' }, params: {} }),
        handler([]),
      ),
    );
    expect(record).not.toHaveBeenCalled();
  });
});
