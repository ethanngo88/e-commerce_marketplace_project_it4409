import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Role } from '../../../common/auth/auth-user';
import { MAX_PAGE } from '../../../common/pagination/paginated';
import {
  OrderStatus,
  PaymentStatus,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
  UserStatus,
} from '../../../generated/prisma/client';

function trimOptional(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function parseIntWithDefault(value: unknown, fallback: number): unknown {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return fallback;
    }
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
  }
  return value;
}

function parseOptionalBoolean(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return value;
}

export class AdminPaginationDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @Transform(({ value }) => parseIntWithDefault(value, 1))
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page phải lớn hơn hoặc bằng 1' })
  @Max(MAX_PAGE, { message: `page tối đa là ${MAX_PAGE}` })
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Transform(({ value }) => parseIntWithDefault(value, 20))
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit phải lớn hơn hoặc bằng 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  limit = 20;
}

export class AdminUsersQueryDto extends AdminPaginationDto {
  @ApiPropertyOptional({ description: 'Tìm theo email hoặc họ tên' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({ enum: Role })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(Role, { message: 'role phải là CUSTOMER, SELLER hoặc ADMIN' })
  role?: Role;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(UserStatus, { message: 'status phải là ACTIVE hoặc BANNED' })
  status?: UserStatus;
}

export class AdminSellersQueryDto extends AdminPaginationDto {
  @ApiPropertyOptional({
    description: 'Tìm theo tên doanh nghiệp, cửa hàng hoặc email',
  })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({ enum: SellerStatus })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(SellerStatus, {
    message: 'status phải là PENDING, APPROVED, REJECTED hoặc SUSPENDED',
  })
  status?: SellerStatus;
}

export class AdminProductsQueryDto extends AdminPaginationDto {
  @ApiPropertyOptional({
    description: 'Tìm theo tên sản phẩm hoặc tên cửa hàng',
  })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(ProductStatus, {
    message: 'status phải là DRAFT, ACTIVE, HIDDEN hoặc BANNED',
  })
  status?: ProductStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsUUID('4', { message: 'storeId phải là UUID hợp lệ' })
  storeId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsUUID('4', { message: 'categoryId phải là UUID hợp lệ' })
  categoryId?: string;
}

export class AdminReviewsQueryDto extends AdminPaginationDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsUUID('4', { message: 'productId phải là UUID hợp lệ' })
  productId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo trạng thái ẩn (true / false)' })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean({ message: 'isHidden phải là true hoặc false' })
  isHidden?: boolean;
}

export class AdminOrdersQueryDto extends AdminPaginationDto {
  @ApiPropertyOptional({ description: 'Tìm theo mã đơn hàng hoặc email khách' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({ enum: OrderStatus })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(OrderStatus, {
    message:
      'status phải là PENDING_PAYMENT, PROCESSING, COMPLETED hoặc CANCELLED',
  })
  status?: OrderStatus;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsDateString({}, { message: 'from phải là ngày hợp lệ theo định dạng ISO' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsDateString({}, { message: 'to phải là ngày hợp lệ theo định dạng ISO' })
  to?: string;
}

export class AdminPaymentsQueryDto extends AdminPaginationDto {
  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(PaymentStatus, {
    message: 'status thanh toán không hợp lệ',
  })
  status?: PaymentStatus;
}

export class AdminRevenueQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsDateString({}, { message: 'from phải là ngày hợp lệ theo định dạng ISO' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsDateString({}, { message: 'to phải là ngày hợp lệ theo định dạng ISO' })
  to?: string;
}

export class AdminTopStoresQueryDto extends AdminRevenueQueryDto {
  @ApiPropertyOptional({ default: 5, minimum: 1, maximum: 50 })
  @Transform(({ value }) => parseIntWithDefault(value, 5))
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit phải lớn hơn hoặc bằng 1' })
  @Max(50, { message: 'limit tối đa là 50' })
  limit = 5;
}

export class AdminOrdersReportQueryDto extends AdminRevenueQueryDto {
  @ApiPropertyOptional({ enum: SellerOrderStatus })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsEnum(SellerOrderStatus, { message: 'status không hợp lệ' })
  status?: SellerOrderStatus;
}
