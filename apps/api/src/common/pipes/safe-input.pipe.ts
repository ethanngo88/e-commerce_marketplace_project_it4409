import {
  ArgumentMetadata,
  HttpStatus,
  Injectable,
  PipeTransform,
} from '@nestjs/common';
import { AppException, ErrorCode } from '../errors/error-codes';

/** DTO sâu nhất của API có 4 cấp (body → variants → phần tử → attributes). */
export const MAX_INPUT_DEPTH = 10;

/** Nửa cặp surrogate đứng lẻ: không mã hóa được thành UTF-8. */
const LONE_SURROGATE = /\p{Surrogate}/u;

/**
 * Chặn dữ liệu mà các bước sau không xử lý được, chạy trước ValidationPipe
 * (doc 19 mục 6). Không có bước này, ai cũng làm API trả 500 được:
 *
 * - Ký tự NUL và surrogate lẻ: chuỗi JSON và query string chứa được, nhưng
 *   PostgreSQL từ chối lưu hay so sánh.
 * - JSON lồng hàng nghìn cấp: body chỉ 40 KB đã làm class-transformer, vốn duyệt
 *   bằng đệ quy, tràn stack. Hàm kiểm tra dưới đây vì vậy duyệt bằng vòng lặp.
 */
@Injectable()
export class SafeInputPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    // `custom` là giá trị do decorator của server tạo (user, file), không phải input.
    if (metadata.type !== 'custom') {
      assertSafeInput(value, metadata.data ?? '');
    }
    return value;
  }
}

export function assertSafeInput(root: unknown, rootPath = ''): void {
  const pending = [{ value: root, path: rootPath, depth: 0 }];

  for (let node = pending.pop(); node; node = pending.pop()) {
    const { value, path, depth } = node;

    if (typeof value === 'string') {
      assertStorableText(value, path);
    } else if (typeof value === 'object' && value !== null) {
      if (depth >= MAX_INPUT_DEPTH) {
        reject(path, 'Dữ liệu lồng quá nhiều cấp');
      }
      for (const [key, child] of Object.entries(value)) {
        assertStorableText(key, path);
        pending.push({
          value: child,
          path: path ? `${path}.${key}` : key,
          depth: depth + 1,
        });
      }
    }
  }
}

function assertStorableText(text: string, path: string): void {
  if (text.includes('\0') || LONE_SURROGATE.test(text)) {
    reject(path, 'Chứa ký tự không hợp lệ');
  }
}

function reject(path: string, message: string): never {
  throw new AppException(
    ErrorCode.VALIDATION_ERROR,
    'Dữ liệu đầu vào không hợp lệ',
    HttpStatus.BAD_REQUEST,
    // Chỉ trả phần đầu đường dẫn: với body lồng sâu nó do người gửi quyết định độ dài.
    [{ field: path.split('.', 4).join('.') || 'body', message }],
  );
}
