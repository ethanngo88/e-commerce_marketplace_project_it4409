import type { Request, Response } from 'express';
import { visitorIpFromProxy } from './visitor-ip';

const SECRET = 'a-shared-secret-of-at-least-32-characters';

function run(secret: string | undefined, headers: Record<string, string>) {
  // Giống Express: `ip` là getter nằm trên prototype.
  const req = Object.create({
    get ip() {
      return '10.0.0.1';
    },
  }) as Request;
  req.headers = { ...headers };
  const next = jest.fn();
  visitorIpFromProxy(secret)(req, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  return req;
}

describe('visitorIpFromProxy', () => {
  it('should use the visitor IP when the secret matches', () => {
    const req = run(SECRET, {
      'x-proxy-secret': SECRET,
      'x-visitor-ip': '203.0.113.7',
    });
    expect(req.ip).toBe('203.0.113.7');
    expect(req.headers).toEqual({});
  });

  it.each([
    [
      'a wrong secret',
      { 'x-proxy-secret': 'x'.repeat(41), 'x-visitor-ip': '203.0.113.7' },
    ],
    ['no secret', { 'x-visitor-ip': '203.0.113.7' }],
    [
      'a value that is not an IP',
      { 'x-proxy-secret': SECRET, 'x-visitor-ip': 'abc' },
    ],
  ])('should ignore the header with %s', (_name, headers) => {
    const req = run(SECRET, headers);
    expect(req.ip).toBe('10.0.0.1');
    expect(req.headers).toEqual({});
  });

  it('should ignore the header when no secret is configured', () => {
    const req = run(undefined, {
      'x-proxy-secret': '',
      'x-visitor-ip': '203.0.113.7',
    });
    expect(req.ip).toBe('10.0.0.1');
  });
});
