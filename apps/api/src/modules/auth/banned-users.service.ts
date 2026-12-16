import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../redis/redis.service';

const KEY_PREFIX = 'auth:banned:';
const DEFAULT_ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

/** Đổi `15m`, `1h`... (định dạng của JWT_ACCESS_EXPIRES_IN) sang mili giây. */
export function durationToMs(value: string | undefined): number {
  const match = /^(\d+)([smhd])$/.exec(value?.trim() ?? '');
  return match
    ? Number(match[1]) * UNIT_MS[match[2]]
    : DEFAULT_ACCESS_TOKEN_TTL_MS;
}

/**
 * Danh sách user vừa bị Admin khóa, để JwtAuthGuard chặn ngay access token còn hạn.
 *
 * Khi khóa, refresh token đã bị thu hồi nên phiên không gia hạn được. Nhưng access
 * token là JWT tự kiểm chứng, còn dùng được tới khi hết hạn (mặc định 15 phút). Danh
 * sách này lấp khoảng đó, nên chỉ cần giữ mỗi user trong đúng một vòng đời access token.
 *
 * Lưu ở hai nơi: bộ nhớ (đủ khi chạy một tiến trình API) và Redis (giữ qua lần khởi
 * động lại và dùng chung khi chạy nhiều tiến trình). Redis lỗi thì vẫn còn bản trong bộ nhớ.
 */
@Injectable()
export class BannedUsersService {
  private readonly bannedUntil = new Map<string, number>();
  private readonly ttlMs: number;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.ttlMs = durationToMs(config.get<string>('JWT_ACCESS_EXPIRES_IN'));
  }

  async markBanned(userId: string): Promise<void> {
    this.bannedUntil.set(userId, Date.now() + this.ttlMs);
    await this.redis.setJson(
      KEY_PREFIX + userId,
      true,
      Math.ceil(this.ttlMs / 1000),
    );
  }

  async clear(userId: string): Promise<void> {
    this.bannedUntil.delete(userId);
    await this.redis.del(KEY_PREFIX + userId);
  }

  async isBanned(userId: string): Promise<boolean> {
    const until = this.bannedUntil.get(userId);
    if (until !== undefined) {
      if (until > Date.now()) {
        return true;
      }
      this.bannedUntil.delete(userId);
    }
    return (await this.redis.getJson<boolean>(KEY_PREFIX + userId)) === true;
  }
}
