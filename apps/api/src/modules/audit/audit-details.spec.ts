import {
  buildAuditDetails,
  MAX_DETAILS_BYTES,
  sanitizeAuditDetails,
} from './audit-details';

describe('audit details', () => {
  it('should drop secret-looking keys at any depth', () => {
    expect(
      sanitizeAuditDetails({
        status: 'BANNED',
        password: 'x',
        newPassword: 'y',
        nested: {
          accessToken: 'z',
          apiSecret: 's',
          vnp_SecureHash: 'h',
          ok: 1,
        },
      }),
    ).toEqual({ status: 'BANNED', nested: { ok: 1 } });
  });

  it('should cut long strings and long arrays', () => {
    const result = sanitizeAuditDetails({
      reason: 'a'.repeat(400),
      ids: Array.from({ length: 60 }, (_, i) => i),
    }) as { reason: string; ids: unknown[] };
    expect(result.reason).toHaveLength(301);
    expect(result.reason.endsWith('…')).toBe(true);
    expect(result.ids).toHaveLength(51);
    expect(result.ids[50]).toBe('… +10');
  });

  it('should return null when nothing is left to record', () => {
    expect(buildAuditDetails({ body: {}, query: undefined })).toBeNull();
    expect(buildAuditDetails({ body: { password: 'x' } })).toBeNull();
  });

  it('should keep the useful parts of the request', () => {
    expect(
      buildAuditDetails({ body: { status: 'BANNED', reason: 'spam' } }),
    ).toEqual({ body: { status: 'BANNED', reason: 'spam' } });
  });

  it('should replace oversized details with a marker', () => {
    const body = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`field${i}`, 'x'.repeat(200)]),
    );
    const result = buildAuditDetails({ body });
    expect(result).toEqual({
      truncated: true,
      originalBytes: expect.any(Number) as number,
    });
    expect(result?.originalBytes as number).toBeGreaterThan(MAX_DETAILS_BYTES);
  });
});
