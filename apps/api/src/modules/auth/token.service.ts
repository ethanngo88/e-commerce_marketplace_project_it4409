import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { AccessTokenPayload, AuthUser } from '../../common/auth/auth-user';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Khoảng thời gian token vừa xoay vẫn được chấp nhận. Nhiều tab mở cùng lúc gửi cùng một
 * cookie, và trang bị tải lại giữa lúc refresh thì trình duyệt chưa kịp nhận cookie mới:
 * cả hai là người dùng thật, không phải token bị lộ.
 */
export const ROTATION_GRACE_MS = 30_000;
/** Số lần xoay liên tiếp tối đa được dò theo trong khoảng trên. */
const MAX_ROTATION_STEPS = 10;

export interface IssuedRefreshToken {
  /** Chuỗi gốc: chỉ gửi cho client qua cookie, không lưu ở đâu khác. */
  token: string;
  expiresAt: Date;
}

export function invalidRefreshToken(): AppException {
  return new AppException(
    ErrorCode.INVALID_REFRESH_TOKEN,
    'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại',
    HttpStatus.UNAUTHORIZED,
  );
}

/** Database chỉ lưu SHA-256 của refresh token (doc 03 mục 6.1). */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Access token (JWT, 15 phút) và refresh token (chuỗi ngẫu nhiên, 7 ngày, xoay vòng).
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly refreshTtlMs: number;
  private readonly rotationKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.refreshTtlMs =
      config.get<number>('REFRESH_TOKEN_EXPIRES_DAYS', 7) * DAY_MS;
    this.rotationKey = createHmac(
      'sha256',
      config.get<string>('JWT_ACCESS_SECRET') ?? randomBytes(32),
    )
      .update('refresh-token-rotation')
      .digest();
  }

  signAccessToken(user: AuthUser): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      roles: user.roles,
    };
    return this.jwt.signAsync(payload);
  }

  async issueRefreshToken(
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
    token = randomBytes(32).toString('base64url'),
  ): Promise<IssuedRefreshToken> {
    const expiresAt = new Date(Date.now() + this.refreshTtlMs);
    await db.refreshToken.create({
      data: { userId, tokenHash: hashRefreshToken(token), expiresAt },
    });
    return { token, expiresAt };
  }

  /** Xóa token hết hạn của user, để bảng không lớn dần theo số lần đăng nhập. */
  async deleteExpired(userId: string): Promise<void> {
    await this.prisma.refreshToken.deleteMany({
      where: { userId, expiresAt: { lt: new Date() } },
    });
  }

  /**
   * Token kế tiếp của một token, tính bằng HMAC với khóa của server. Nhờ đó tìm lại được
   * đúng token đã cấp khi xoay mà không phải lưu chuỗi gốc hay thêm cột liên kết, và
   * người chỉ có token cũ không tự tính ra token mới.
   */
  private successorOf(token: string): string {
    return createHmac('sha256', this.rotationKey)
      .update(token)
      .digest('base64url');
  }

  /**
   * Xoay vòng (FR-AUTH-04): thu hồi token đang dùng và cấp token mới.
   *
   * Token vừa được xoay trong `ROTATION_GRACE_MS` trả lại đúng token kế tiếp. Ngoài khoảng
   * đó, token đã bị thu hồi mà vẫn được gửi lên nghĩa là nó đã lọt ra ngoài: thu hồi mọi
   * refresh token của user, buộc đăng nhập lại. Token bị thu hồi do đăng xuất, đổi mật
   * khẩu hay khóa tài khoản không có token kế tiếp nên không được hưởng khoảng này.
   */
  async rotateRefreshToken(
    token: string | undefined,
  ): Promise<{ userId: string; refresh: IssuedRefreshToken }> {
    if (!token) {
      throw invalidRefreshToken();
    }

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(token) },
    });
    if (!stored) {
      throw invalidRefreshToken();
    }
    if (stored.revokedAt) {
      return this.resumeRotation(token, stored.userId, stored.revokedAt);
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw invalidRefreshToken();
    }

    const refresh = await this.prisma.$transaction(async (tx) => {
      // Điều kiện `revokedAt: null` khiến hai request dùng cùng token cùng lúc
      // chỉ có một request thu hồi được; request còn lại bị coi là dùng lại.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (count === 0) {
        return null;
      }
      return this.issueRefreshToken(stored.userId, tx, this.successorOf(token));
    });

    // Request khác vừa xoay cùng token này.
    return refresh
      ? { userId: stored.userId, refresh }
      : this.resumeRotation(token, stored.userId, new Date());
  }

  /** Dò theo chuỗi xoay vòng tới token còn hiệu lực, nếu mọi bước đều vừa xảy ra. */
  private async resumeRotation(
    token: string,
    userId: string,
    revokedAt: Date,
  ): Promise<{ userId: string; refresh: IssuedRefreshToken }> {
    const oldest = Date.now() - ROTATION_GRACE_MS;
    let current = token;
    let currentRevokedAt: Date | null = revokedAt;

    for (let step = 0; step < MAX_ROTATION_STEPS; step++) {
      if (!currentRevokedAt || currentRevokedAt.getTime() < oldest) {
        break;
      }
      current = this.successorOf(current);
      const next = await this.prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(current) },
      });
      if (!next) {
        break;
      }
      if (!next.revokedAt && next.expiresAt.getTime() > Date.now()) {
        return {
          userId,
          refresh: { token: current, expiresAt: next.expiresAt },
        };
      }
      currentRevokedAt = next.revokedAt;
    }

    await this.revokeAllForUser(userId);
    this.logger.warn(
      `Revoked refresh token reused for user ${userId}; all sessions revoked`,
    );
    throw invalidRefreshToken();
  }

  /** Đăng xuất (FR-AUTH-05). Token không tồn tại hoặc đã thu hồi thì bỏ qua. */
  async revokeRefreshToken(token: string | undefined): Promise<void> {
    if (!token) {
      return;
    }
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Dùng khi phát hiện token bị dùng lại, và khi Admin khóa tài khoản (T-22). */
  async revokeAllForUser(
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await db.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
