import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';

/** Số lần sai mật khẩu liên tiếp cho một email trước khi phải chờ. */
export const MAX_FAILED_LOGINS = 10;
export const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Vượt số email này thì dọn các mục đã hết hạn, để kẻ tấn công không làm đầy bộ nhớ. */
const PRUNE_THRESHOLD = 10_000;

interface Attempts {
  count: number;
  resetAt: number;
}

/**
 * Chặn dò mật khẩu một tài khoản từ nhiều IP; giới hạn theo IP ở controller không chặn
 * được cách này. Đếm theo email được nhập, kể cả email không tồn tại, để phản hồi không
 * cho biết email nào đã đăng ký.
 *
 * Bộ đếm nằm trong bộ nhớ: đủ cho một tiến trình API. Chạy nhiều tiến trình thì mỗi tiến
 * trình đếm riêng, cần chuyển sang Redis.
 */
@Injectable()
export class LoginAttemptsService {
  private readonly attempts = new Map<string, Attempts>();

  /**
   * Ghi nhận một lần thử trước khi so mật khẩu. Đếm trước để nhiều request gửi cùng lúc
   * không vượt được giới hạn trong lúc bcrypt đang chạy.
   */
  begin(email: string): void {
    const now = Date.now();
    const current = this.attempts.get(email);
    if (!current || current.resetAt <= now) {
      this.prune(now);
      this.attempts.set(email, {
        count: 1,
        resetAt: now + FAILED_LOGIN_WINDOW_MS,
      });
      return;
    }
    if (current.count >= MAX_FAILED_LOGINS) {
      const minutes = Math.ceil((current.resetAt - now) / 60_000);
      throw new AppException(
        ErrorCode.TOO_MANY_REQUESTS,
        `Bạn đã nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau ${minutes} phút`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    current.count += 1;
  }

  /** Đăng nhập đúng: xóa bộ đếm. */
  succeed(email: string): void {
    this.attempts.delete(email);
  }

  private prune(now: number): void {
    if (this.attempts.size < PRUNE_THRESHOLD) {
      return;
    }
    for (const [email, entry] of this.attempts) {
      if (entry.resetAt <= now) {
        this.attempts.delete(email);
      }
    }
  }
}
