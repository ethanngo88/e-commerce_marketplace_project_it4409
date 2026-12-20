import { ExecutionContext, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException, ErrorCode } from '../errors/error-codes';
import { CsrfGuard } from './csrf.guard';

const WEB = 'http://localhost:3000';
const API_HOST = 'localhost:4000';

interface FakeRequest {
  method: string;
  headers: Record<string, string>;
}

function contextFor(req: FakeRequest): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function post(headers: Record<string, string> = {}): FakeRequest {
  return { method: 'POST', headers: { host: API_HOST, ...headers } };
}

describe('CsrfGuard', () => {
  let guard: CsrfGuard;

  const run = (req: FakeRequest) => guard.canActivate(contextFor(req));

  const rejection = (req: FakeRequest): AppException => {
    try {
      run(req);
    } catch (error) {
      if (error instanceof AppException) {
        return error;
      }
      throw error;
    }
    throw new Error('Guard không từ chối request');
  };

  beforeEach(() => {
    const config = {
      get: jest.fn().mockReturnValue(`${WEB}/`),
    } as unknown as ConfigService;
    guard = new CsrfGuard(config);
  });

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'should never block %s, even from another site',
    (method) => {
      expect(
        run({
          method,
          headers: {
            origin: 'https://evil.example',
            'sec-fetch-site': 'cross-site',
          },
        }),
      ).toBe(true);
    },
  );

  it('should allow writes from the web origin (trailing slash and case ignored)', () => {
    expect(run(post({ origin: WEB }))).toBe(true);
    expect(run(post({ origin: 'HTTP://LOCALHOST:3000' }))).toBe(true);
  });

  it('should allow every address listed in CORS_ORIGIN, and only those', () => {
    const config = {
      get: () => 'https://shop.example, https://shop.onrender.com/,rac',
    } as unknown as ConfigService;
    guard = new CsrfGuard(config);

    expect(run(post({ origin: 'https://shop.example' }))).toBe(true);
    expect(run(post({ origin: 'https://shop.onrender.com' }))).toBe(true);
    expect(rejection(post({ origin: WEB })).code).toBe(
      ErrorCode.CROSS_SITE_REQUEST_REJECTED,
    );
  });

  it('should allow writes from the API itself, e.g. Swagger UI', () => {
    expect(run(post({ origin: `http://${API_HOST}` }))).toBe(true);
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['a subdomain of the web host', 'http://evil.localhost:3000'],
    ['a look-alike host', 'http://localhost.evil.example:3000'],
    ['the web host on another port', 'http://localhost:3001'],
    ['a sandboxed iframe or cross-site redirect', 'null'],
    ['a non-http scheme', 'file://'],
  ])('should reject writes from %s', (_case, origin) => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const error = rejection({
        method,
        headers: { host: API_HOST, origin },
      });
      expect(error.code).toBe(ErrorCode.CROSS_SITE_REQUEST_REJECTED);
      expect(error.getStatus()).toBe(HttpStatus.FORBIDDEN);
    }
  });

  it('should fall back to Sec-Fetch-Site when the browser sends no Origin', () => {
    expect(rejection(post({ 'sec-fetch-site': 'cross-site' })).code).toBe(
      ErrorCode.CROSS_SITE_REQUEST_REJECTED,
    );
    expect(run(post({ 'sec-fetch-site': 'same-site' }))).toBe(true);
    expect(run(post({ 'sec-fetch-site': 'same-origin' }))).toBe(true);
  });

  it('should allow requests without Origin or Sec-Fetch-Site (servers, curl, tests)', () => {
    expect(run(post())).toBe(true);
    expect(run(post({ 'content-type': 'application/json' }))).toBe(true);
  });

  it.each([
    'application/x-www-form-urlencoded',
    'text/plain;charset=UTF-8',
    'Text/Plain',
  ])('should reject a %s body with 415, even from the web origin', (type) => {
    const error = rejection(post({ origin: WEB, 'content-type': type }));
    expect(error.code).toBe(ErrorCode.UNSUPPORTED_MEDIA_TYPE);
    expect(error.getStatus()).toBe(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
  });

  it('should accept JSON and multipart bodies', () => {
    expect(
      run(
        post({
          origin: WEB,
          'content-type': 'application/json; charset=utf-8',
        }),
      ),
    ).toBe(true);
    expect(
      run(
        post({
          origin: WEB,
          'content-type': 'multipart/form-data; boundary=----x',
        }),
      ),
    ).toBe(true);
  });
});
