import { plainToInstance, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsEnum(NodeEnv)
  @IsOptional()
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  API_PORT: number = 4000;

  /** Địa chỉ của web; nhiều địa chỉ thì cách nhau bằng dấu phẩy. */
  @IsString()
  @IsOptional()
  CORS_ORIGIN: string = 'http://localhost:3000';

  /**
   * Số reverse proxy đứng trước API (production sau Caddy: 1). Express chỉ tin
   * header X-Forwarded-For qua đúng số proxy này khi xác định IP của client,
   * và rate limit dựa vào IP đó. Để 0 khi không có proxy, nếu không client có
   * thể tự đặt header để giả IP.
   */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  TRUST_PROXY_HOPS: number = 0;

  /**
   * Khóa chung với web khi web và API là hai dịch vụ công khai riêng (Render): chỉ request
   * có khóa này mới được chuyển IP của khách qua header X-Visitor-IP.
   */
  @IsString()
  @MinLength(32)
  @IsOptional()
  PROXY_SHARED_SECRET?: string;

  /**
   * Rate limit theo IP trong 60 giây (NFR-06). Chỉ nâng khi chạy E2E: mọi request
   * của trình duyệt test đi qua cùng một IP (gateway Docker).
   */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  THROTTLE_LIMIT: number = 100;

  /** Số lần đăng nhập/đăng ký tối đa mỗi phút trên một IP (chống dò mật khẩu). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  AUTH_THROTTLE_LIMIT: number = 10;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  /**
   * Số kết nối tối đa tới PostgreSQL của một tiến trình API. Session pooler của Supabase
   * mặc định chỉ nhận 15 kết nối cho tất cả tiến trình, kể cả bản cũ và bản mới cùng chạy
   * lúc triển khai, nên phải hạ xuống khi dùng Supabase.
   */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  DATABASE_POOL_MAX: number = 10;

  @IsString()
  @IsOptional()
  REDIS_URL?: string;

  // Bắt buộc ở mọi môi trường: đăng nhập (T-10) cần khóa để ký access token.
  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET!: string;

  // Số kèm đơn vị: s (giây), m (phút), h (giờ), d (ngày). Ví dụ 15m.
  @Matches(/^\d+[smhd]$/, {
    message: 'JWT_ACCESS_EXPIRES_IN phải có dạng số + đơn vị, ví dụ 15m',
  })
  @IsOptional()
  JWT_ACCESS_EXPIRES_IN: string = '15m';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  REFRESH_TOKEN_EXPIRES_DAYS: number = 7;

  @Type(() => Number)
  @IsInt()
  @Min(4)
  @IsOptional()
  BCRYPT_ROUNDS: number = 10;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  PAYMENT_EXPIRES_MINUTES: number = 15;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  SHIPPING_FEE_PER_SELLER_ORDER: number = 30000;

  @IsString()
  @IsOptional()
  CLOUDINARY_CLOUD_NAME?: string;

  @IsString()
  @IsOptional()
  CLOUDINARY_API_KEY?: string;

  @IsString()
  @IsOptional()
  CLOUDINARY_API_SECRET?: string;
}

/**
 * Bỏ các biến để trống hoặc chỉ có khoảng trắng, để chúng nhận giá trị mặc định.
 * Nếu giữ lại, `@Type(() => Number)` đổi '' thành 0 trước mọi bước kiểm tra,
 * ví dụ `SHIPPING_FEE_PER_SELLER_ORDER=` sẽ thành phí ship 0đ.
 */
function withoutBlankValues(
  config: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config).filter(
      ([, value]) => !(typeof value === 'string' && value.trim() === ''),
    ),
  );
}

/** Chuỗi mẫu trong `.env.example`: không được dùng khi chạy production (doc 10 mục O2). */
export const PLACEHOLDER_JWT_ACCESS_SECRET =
  'replace-with-a-random-string-at-least-32-characters-long';

export function validateEnv(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    withoutBlankValues(config),
    {
      enableImplicitConversion: true,
      exposeDefaultValues: true,
    },
  );

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    const details = errors
      .map(
        (e) =>
          `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
      )
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  if (
    validatedConfig.NODE_ENV === NodeEnv.Production &&
    validatedConfig.JWT_ACCESS_SECRET === PLACEHOLDER_JWT_ACCESS_SECRET
  ) {
    throw new Error(
      'Invalid environment configuration: JWT_ACCESS_SECRET: cannot use the example placeholder in production',
    );
  }

  return validatedConfig;
}
