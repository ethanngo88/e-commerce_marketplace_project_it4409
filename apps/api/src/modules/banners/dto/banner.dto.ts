import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';
import {
  INTERNAL_PATH_MESSAGE,
  INTERNAL_PATH_PATTERN,
} from '../../../common/validators/internal-path';
import { BannerTheme } from '../../../generated/prisma/client';

/** Số banner tối đa trong bảng (cả đang tắt). */
export const MAX_BANNERS = 20;
/** Số banner tối đa trả cho trang chủ. */
export const MAX_PUBLIC_BANNERS = 10;

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Chuỗi rỗng sau khi trim thành `null` để xóa giá trị của cột cho phép NULL. */
function trimNullable(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export class CreateBannerDto {
  @ApiPropertyOptional({ maxLength: 60, example: 'Tuần lễ công nghệ' })
  @IsOptional()
  @Transform(({ value }) => trimNullable(value))
  @IsString({ message: 'Dòng nhỏ phía trên phải là chuỗi' })
  @MaxLength(60, { message: 'Dòng nhỏ phía trên tối đa 60 ký tự' })
  eyebrow?: string | null;

  @ApiProperty({ maxLength: 120 })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Tiêu đề phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề' })
  @MaxLength(120, { message: 'Tiêu đề tối đa 120 ký tự' })
  title!: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Transform(({ value }) => trimNullable(value))
  @IsString({ message: 'Mô tả phải là chuỗi' })
  @MaxLength(300, { message: 'Mô tả tối đa 300 ký tự' })
  description?: string | null;

  @ApiProperty({ maxLength: 40, example: 'Mua ngay' })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Nhãn nút phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập nhãn nút' })
  @MaxLength(40, { message: 'Nhãn nút tối đa 40 ký tự' })
  ctaLabel!: string;

  @ApiProperty({ maxLength: 300, example: '/products?categorySlug=sach' })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Đường dẫn phải là chuỗi' })
  @MaxLength(300, { message: 'Đường dẫn tối đa 300 ký tự' })
  @Matches(INTERNAL_PATH_PATTERN, {
    message: `Đường dẫn ${INTERNAL_PATH_MESSAGE}`,
  })
  linkUrl!: string;

  @ApiPropertyOptional({ enum: BannerTheme, default: BannerTheme.PROMO })
  @IsOptionalNotNull()
  @IsEnum(BannerTheme, { message: 'Kiểu nền không hợp lệ' })
  theme?: BannerTheme;

  @ApiPropertyOptional({ default: true })
  @IsOptionalNotNull()
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-20T00:00:00Z' })
  @IsOptional()
  @IsDateString({}, { message: 'startsAt phải là thời điểm ISO 8601 hợp lệ' })
  startsAt?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsDateString({}, { message: 'endsAt phải là thời điểm ISO 8601 hợp lệ' })
  endsAt?: string | null;
}

export class UpdateBannerDto {
  @ApiPropertyOptional({ maxLength: 60, nullable: true })
  @IsOptional()
  @Transform(({ value }) => trimNullable(value))
  @IsString({ message: 'Dòng nhỏ phía trên phải là chuỗi' })
  @MaxLength(60, { message: 'Dòng nhỏ phía trên tối đa 60 ký tự' })
  eyebrow?: string | null;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptionalNotNull()
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Tiêu đề phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề' })
  @MaxLength(120, { message: 'Tiêu đề tối đa 120 ký tự' })
  title?: string;

  @ApiPropertyOptional({ maxLength: 300, nullable: true })
  @IsOptional()
  @Transform(({ value }) => trimNullable(value))
  @IsString({ message: 'Mô tả phải là chuỗi' })
  @MaxLength(300, { message: 'Mô tả tối đa 300 ký tự' })
  description?: string | null;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptionalNotNull()
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Nhãn nút phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập nhãn nút' })
  @MaxLength(40, { message: 'Nhãn nút tối đa 40 ký tự' })
  ctaLabel?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptionalNotNull()
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Đường dẫn phải là chuỗi' })
  @MaxLength(300, { message: 'Đường dẫn tối đa 300 ký tự' })
  @Matches(INTERNAL_PATH_PATTERN, {
    message: `Đường dẫn ${INTERNAL_PATH_MESSAGE}`,
  })
  linkUrl?: string;

  @ApiPropertyOptional({ enum: BannerTheme })
  @IsOptionalNotNull()
  @IsEnum(BannerTheme, { message: 'Kiểu nền không hợp lệ' })
  theme?: BannerTheme;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString({}, { message: 'startsAt phải là thời điểm ISO 8601 hợp lệ' })
  startsAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString({}, { message: 'endsAt phải là thời điểm ISO 8601 hợp lệ' })
  endsAt?: string | null;
}

export class ReorderBannersDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'ID của mọi banner theo thứ tự mới',
  })
  @IsArray({ message: 'ids phải là mảng' })
  @ArrayMinSize(1, { message: 'ids không được rỗng' })
  @ArrayMaxSize(MAX_BANNERS, { message: `ids tối đa ${MAX_BANNERS} phần tử` })
  @ArrayUnique({ message: 'ids không được trùng nhau' })
  @IsUUID('all', { each: true, message: 'Mỗi ID banner phải là UUID hợp lệ' })
  ids!: string[];
}

export class PublicBannerDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiPropertyOptional({ nullable: true })
  eyebrow!: string | null;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiProperty()
  ctaLabel!: string;

  @ApiProperty()
  linkUrl!: string;

  @ApiProperty({ enum: BannerTheme })
  theme!: BannerTheme;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;
}

export class BannerDto extends PublicBannerDto {
  @ApiProperty()
  sortOrder!: number;

  @ApiProperty()
  isActive!: boolean;

  @ApiPropertyOptional({ nullable: true })
  startsAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  endsAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
