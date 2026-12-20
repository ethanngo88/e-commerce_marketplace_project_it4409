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
import {
  parseIntWithDefault,
  parseOptionalBoolean,
  trimOptional,
} from '../../../common/dto/transforms';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';
import {
  OrderStatus,
  PaymentStatus,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
  UserStatus,
} from '../../../generated/prisma/client';

export class AdminUsersQueryDto extends PageQueryDto {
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

export class AdminSellersQueryDto extends PageQueryDto {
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

export class AdminProductsQueryDto extends PageQueryDto {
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

export class AdminReviewsQueryDto extends PageQueryDto {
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

export class AdminOrdersQueryDto extends PageQueryDto {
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

export class AdminPaymentsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Tìm theo mã đơn hàng' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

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
