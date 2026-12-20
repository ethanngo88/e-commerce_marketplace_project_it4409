import { EventEmitter } from 'events';
import { createRequestLogger, RequestWithId } from './request-logger';

type FakeResponse = EventEmitter & {
  statusCode: number;
  writableFinished: boolean;
  setHeader: jest.Mock;
};

describe('createRequestLogger', () => {
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const middleware = createRequestLogger(logger);

  const send = (
    req: Partial<RequestWithId>,
    status: number,
    finished = true,
  ) => {
    const request = {
      method: 'GET',
      originalUrl: '/api/products',
      headers: {},
      ...req,
    } as RequestWithId;
    const response = Object.assign(new EventEmitter(), {
      statusCode: status,
      writableFinished: finished,
      setHeader: jest.fn(),
    }) as FakeResponse;
    const next = jest.fn();

    middleware(request, response as never, next);
    expect(next).toHaveBeenCalledTimes(1);
    response.emit('close');

    return { request, response };
  };

  beforeEach(() => jest.clearAllMocks());

  it('should log one entry and return the same request id in the header', () => {
    const { request, response } = send({}, 200);

    expect(logger.log).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledWith({
      requestId: request.requestId,
      method: 'GET',
      path: '/api/products',
      status: 200,
      durationMs: expect.any(Number),
    });
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-Request-Id',
      request.requestId,
    );
  });

  it('should never log the query string', () => {
    send(
      {
        originalUrl:
          '/api/payments/vnpay/return?vnp_Amount=100&vnp_SecureHash=abc',
      },
      200,
    );

    expect(JSON.stringify(logger.log.mock.calls)).not.toContain('vnp_');
    expect(logger.log.mock.calls[0][0].path).toBe('/api/payments/vnpay/return');
  });

  it('should keep a well-formed request id sent by the proxy', () => {
    const { request } = send(
      { headers: { 'x-request-id': 'proxy_0123-abc' } },
      200,
    );

    expect(request.requestId).toBe('proxy_0123-abc');
  });

  it.each([
    ['too short', 'abc'],
    ['line break', 'abcdefgh\n{"level":"error"}'],
    ['too long', 'a'.repeat(65)],
    ['repeated header', ['abcdefgh', 'ijklmnop']],
  ])('should replace an unsafe request id: %s', (_name, value) => {
    const { request } = send({ headers: { 'x-request-id': value } }, 200);

    expect(request.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('should include the user id when the request is authenticated', () => {
    send({ user: { id: 'user-1', email: 'a@example.com', roles: [] } }, 200);

    expect(logger.log.mock.calls[0][0].userId).toBe('user-1');
    expect(JSON.stringify(logger.log.mock.calls)).not.toContain('@');
  });

  it('should choose the log level from the status code', () => {
    send({}, 404);
    send({}, 503);

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('should warn when the client disconnects before the response is sent', () => {
    send({}, 200, false);

    expect(logger.warn.mock.calls[0][0].aborted).toBe(true);
  });

  it('should skip successful health checks but log failed ones', () => {
    send({ originalUrl: '/api/health' }, 200);
    expect(logger.log).not.toHaveBeenCalled();

    send({ originalUrl: '/api/health' }, 503);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
