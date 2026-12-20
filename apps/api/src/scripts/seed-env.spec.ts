import { SEED_CUSTOMER, SEED_SELLERS } from '../../prisma/seed-data';
import {
  isRemoteDatabase,
  PUBLIC_SAMPLE_PASSWORD,
  requirePassword,
  SEED_USER_EMAILS,
} from './seed-env';

describe('seed-env', () => {
  afterEach(() => {
    delete process.env.SEED_TEST_PASSWORD;
  });

  it('lists the same accounts as the seed data', () => {
    const seeded = [
      ...SEED_SELLERS.map((seller) => seller.user.email),
      SEED_CUSTOMER.email,
    ];
    expect([...SEED_USER_EMAILS].sort()).toEqual(seeded.sort());
  });

  it.each([
    ['postgresql://u:p@localhost:5432/db', false],
    ['postgresql://u:p@127.0.0.1:5432/db', false],
    ['postgresql://u:p@postgres:5432/db', false],
    ['postgresql://u:p@host.docker.internal:5432/db', false],
    ['postgresql://u:p@aws-0-x.pooler.supabase.com:5432/postgres', true],
    ['not a url', false],
  ])('%s is remote: %s', (url, expected) => {
    expect(isRemoteDatabase(url)).toBe(expected);
  });

  it('rejects the public sample password unless it is allowed', () => {
    process.env.SEED_TEST_PASSWORD = PUBLIC_SAMPLE_PASSWORD;
    expect(requirePassword('SEED_TEST_PASSWORD', { allowSample: true })).toBe(
      PUBLIC_SAMPLE_PASSWORD,
    );
    expect(() =>
      requirePassword('SEED_TEST_PASSWORD', { allowSample: false }),
    ).toThrow(/mật khẩu mẫu/);
  });

  it.each(['short1', 'onlyletters', '12345678'])('rejects %s', (value) => {
    process.env.SEED_TEST_PASSWORD = value;
    expect(() =>
      requirePassword('SEED_TEST_PASSWORD', { allowSample: true }),
    ).toThrow(/8–72 ký tự/);
  });
});
