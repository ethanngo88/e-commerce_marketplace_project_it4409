import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { Role } from '../../common/auth/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import {
  hashRefreshToken,
  ROTATION_GRACE_MS,
  TokenService,
} from './token.service';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('TokenService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let jwt: JwtService;
  let service: TokenService;

  const storedToken = (overrides: Record<string, unknown> = {}) => ({
    id: 'token-1',
    userId: 'user-1',
    tokenHash: hashRefreshToken('old-token'),
    expiresAt: new Date(Date.now() + DAY_MS),
    revokedAt: null,
    createdAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      (fn: (tx: PrismaService) => unknown) => fn(prisma),
    );
    prisma.refreshToken.create.mockResolvedValue(storedToken() as never);
    jwt = new JwtService({
      secret: 'unit-test-secret-at-least-32-characters',
      signOptions: { expiresIn: '15m' },
    });
    const config = {
      get: (key: string, defaultValue?: unknown) =>
        key === 'REFRESH_TOKEN_EXPIRES_DAYS' ? 7 : defaultValue,
    } as unknown as ConfigService;
    service = new TokenService(prisma, jwt, config);
  });

  it('should sign an access token with sub, email and roles', async () => {
    const token = await service.signAccessToken({
      id: 'user-1',
      email: 'an@example.com',
      roles: [Role.CUSTOMER],
    });

    await expect(jwt.verifyAsync(token)).resolves.toMatchObject({
      sub: 'user-1',
      email: 'an@example.com',
      roles: ['CUSTOMER'],
    });
  });

  it('should store only the SHA-256 hash when issuing a refresh token', async () => {
    const { token, expiresAt } = await service.issueRefreshToken('user-1');

    const { data } = prisma.refreshToken.create.mock.calls[0][0];
    expect(data.tokenHash).toBe(hashRefreshToken(token));
    expect(data.tokenHash).not.toContain(token);
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(7 * DAY_MS - 5000);
  });

  it('should revoke the old token and issue a new one when rotating', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue(storedToken() as never);
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.rotateRefreshToken('old-token');

    expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashRefreshToken('old-token') },
    });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'token-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(result.userId).toBe('user-1');
    expect(result.refresh.token).not.toBe('old-token');
    expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
  });

  /** Bảng refresh_tokens trong bộ nhớ, đủ cho luồng xoay vòng. */
  function useTable(...rows: ReturnType<typeof storedToken>[]) {
    const table = new Map(rows.map((row) => [row.tokenHash, row]));
    prisma.refreshToken.findUnique.mockImplementation(((args: {
      where: { tokenHash: string };
    }) =>
      Promise.resolve(
        structuredClone(table.get(args.where.tokenHash) ?? null),
      )) as never);
    prisma.refreshToken.updateMany.mockImplementation(((args: {
      where: { id?: string; userId?: string };
      data: { revokedAt: Date };
    }) => {
      const hits = [...table.values()].filter(
        (row) =>
          row.revokedAt === null &&
          (args.where.id ? row.id === args.where.id : true),
      );
      hits.forEach((row) => Object.assign(row, args.data));
      return Promise.resolve({ count: hits.length });
    }) as never);
    prisma.refreshToken.create.mockImplementation(((args: {
      data: { tokenHash: string; expiresAt: Date };
    }) => {
      const row = storedToken({ id: `token-${table.size + 1}`, ...args.data });
      table.set(row.tokenHash, row);
      return Promise.resolve(row);
    }) as never);
    return table;
  }

  it('should give every tab the same new token when they refresh at the same time', async () => {
    const table = useTable(storedToken());

    const results = await Promise.all(
      [1, 2, 3].map(() => service.rotateRefreshToken('old-token')),
    );

    const tokens = new Set(results.map((r) => r.refresh.token));
    expect(tokens.size).toBe(1);
    expect(table.size).toBe(2);
    // Cookie vừa nhận vẫn dùng tiếp được.
    const [next] = tokens;
    await expect(service.rotateRefreshToken(next)).resolves.toMatchObject({
      userId: 'user-1',
    });
    // Tab chậm gửi token gốc sau hai lần xoay vẫn nhận token đang còn hiệu lực.
    const late = await service.rotateRefreshToken('old-token');
    expect(table.get(hashRefreshToken(late.refresh.token))?.revokedAt).toBe(
      null,
    );
  });

  it('should revoke all sessions when a rotated token comes back after the grace period', async () => {
    const table = useTable(storedToken());
    await service.rotateRefreshToken('old-token');
    const old = table.get(hashRefreshToken('old-token'))!;
    Object.assign(old, {
      revokedAt: new Date(Date.now() - ROTATION_GRACE_MS - 1),
    });

    await expect(service.rotateRefreshToken('old-token')).rejects.toMatchObject(
      { code: 'INVALID_REFRESH_TOKEN' },
    );
    expect([...table.values()].every((row) => row.revokedAt !== null)).toBe(
      true,
    );
  });

  it('should not extend the grace period to a token revoked by logout, a ban or a password change', async () => {
    const table = useTable(storedToken(), storedToken({ tokenHash: 'other' }));
    await service.revokeAllForUser('user-1');

    await expect(service.rotateRefreshToken('old-token')).rejects.toMatchObject(
      { code: 'INVALID_REFRESH_TOKEN' },
    );
    expect(table.size).toBe(2);
  });

  it('should revoke all tokens of the user when a revoked token is reused', async () => {
    prisma.refreshToken.findUnique.mockImplementation(((args: {
      where: { tokenHash: string };
    }) =>
      Promise.resolve(
        args.where.tokenHash === hashRefreshToken('old-token')
          ? storedToken({ revokedAt: new Date() })
          : null,
      )) as never);

    await expect(service.rotateRefreshToken('old-token')).rejects.toMatchObject(
      { code: 'INVALID_REFRESH_TOKEN' },
    );
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('should reject an expired refresh token', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue(
      storedToken({ expiresAt: new Date(Date.now() - 1000) }) as never,
    );

    await expect(service.rotateRefreshToken('old-token')).rejects.toMatchObject(
      { code: 'INVALID_REFRESH_TOKEN', status: 401 },
    );
  });

  it.each([undefined, 'unknown-token'])(
    'should reject a missing or unknown refresh token (%p)',
    async (token) => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);

      await expect(service.rotateRefreshToken(token)).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    },
  );

  it('should revoke only the given token on logout', async () => {
    await service.revokeRefreshToken('old-token');

    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { tokenHash: hashRefreshToken('old-token'), revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
