import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../redis/redis.service';
import { BannedUsersService, durationToMs } from './banned-users.service';

describe('BannedUsersService', () => {
  let redis: jest.Mocked<Pick<RedisService, 'getJson' | 'setJson' | 'del'>>;
  let service: BannedUsersService;

  beforeEach(() => {
    redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
    };
    service = new BannedUsersService(
      redis as unknown as RedisService,
      new ConfigService({ JWT_ACCESS_EXPIRES_IN: '15m' }),
    );
  });

  it('should treat a user as banned right after markBanned, even when Redis is unavailable', async () => {
    redis.setJson.mockResolvedValue(undefined); // Redis fail-open: không lưu được

    await service.markBanned('user-1');

    await expect(service.isBanned('user-1')).resolves.toBe(true);
    await expect(service.isBanned('user-2')).resolves.toBe(false);
    expect(redis.setJson).toHaveBeenCalledWith('auth:banned:user-1', true, 900);
  });

  it('should read the ban from Redis when this process did not see it (restart, other instance)', async () => {
    redis.getJson.mockResolvedValue(true);

    await expect(service.isBanned('user-1')).resolves.toBe(true);
    expect(redis.getJson).toHaveBeenCalledWith('auth:banned:user-1');
  });

  it('should lift the ban immediately on clear', async () => {
    await service.markBanned('user-1');
    await service.clear('user-1');

    await expect(service.isBanned('user-1')).resolves.toBe(false);
    expect(redis.del).toHaveBeenCalledWith('auth:banned:user-1');
  });

  it('should forget a ban once the access-token lifetime has passed', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-11T00:00:00Z') });
    try {
      await service.markBanned('user-1');
      jest.setSystemTime(new Date('2026-12-11T00:15:01Z'));

      await expect(service.isBanned('user-1')).resolves.toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['15m', 900_000],
    ['30s', 30_000],
    ['2h', 7_200_000],
    ['1d', 86_400_000],
    [undefined, 900_000],
    ['bad', 900_000],
  ])('durationToMs(%p) = %p', (input, expected) => {
    expect(durationToMs(input)).toBe(expected);
  });
});
