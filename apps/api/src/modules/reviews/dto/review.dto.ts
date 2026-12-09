import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_PAGE } from '../../../common/pagination/paginated';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';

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

function parseOptionalInt(value: unknown): unknown {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return undefined;
    }
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
    return Number(trimmed);
  }
  return value;
}

function trimCommentOrNull(value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export class CreateReviewDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4', { message: 'orderItemId phải là UUID hợp lệ' })
  orderItemId!: string;

  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  @IsInt({ message: 'rating phải là số nguyên từ 1 đến 5' })
  @Min(1, { message: 'rating tối thiểu là 1' })
  @Max(5, { message: 'rating tối đa là 5' })
  rating!: number;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimCommentOrNull(value))
  @IsString({ message: 'Nội dung đánh giá phải là chuỗi ký tự' })
  @MaxLength(1000, { message: 'Nội dung đánh giá tối đa 1.000 ký tự' })
  comment?: string;
}

export class UpdateReviewDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5, example: 4 })
  @IsOptionalNotNull()
  @IsInt({ message: 'rating phải là số nguyên từ 1 đến 5' })
  @Min(1, { message: 'rating tối thiểu là 1' })
  @Max(5, { message: 'rating tối đa là 5' })
  rating?: number;

  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimCommentOrNull(value))
  @IsString({ message: 'Nội dung đánh giá phải là chuỗi ký tự' })
  @MaxLength(1000, { message: 'Nội dung đánh giá tối đa 1.000 ký tự' })
  comment?: string | null;
}

export class QueryProductReviewsDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @Transform(({ value }: { value: unknown }) => parseOptionalInt(value))
  @IsOptional()
  @IsInt({ message: 'rating phải là số nguyên từ 1 đến 5' })
  @Min(1, { message: 'rating tối thiểu là 1' })
  @Max(5, { message: 'rating tối đa là 5' })
  rating?: number;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @Transform(({ value }: { value: unknown }) => parseIntWithDefault(value, 1))
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page tối thiểu là 1' })
  @Max(MAX_PAGE, { message: `page tối đa là ${MAX_PAGE}` })
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Transform(({ value }: { value: unknown }) => parseIntWithDefault(value, 20))
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  limit = 20;
}

export class QueryMyReviewsDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @Transform(({ value }: { value: unknown }) => parseIntWithDefault(value, 1))
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page tối thiểu là 1' })
  @Max(MAX_PAGE, { message: `page tối đa là ${MAX_PAGE}` })
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Transform(({ value }: { value: unknown }) => parseIntWithDefault(value, 20))
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  limit = 20;
}

export class ReviewUserDto {
  @ApiProperty()
  fullName!: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;
}

export class ReviewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  rating!: number;

  @ApiPropertyOptional({ nullable: true })
  comment!: string | null;

  @ApiProperty({ type: ReviewUserDto })
  user!: ReviewUserDto;

  @ApiProperty()
  variantName!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class ReviewSummaryDto {
  @ApiProperty()
  ratingAvg!: number;

  @ApiProperty()
  ratingCount!: number;

  @ApiProperty({ type: Object })
  distribution!: Record<1 | 2 | 3 | 4 | 5, number>;
}

export class MyReviewProductDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional({ nullable: true })
  thumbnailUrl!: string | null;
}

export class MyReviewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  orderItemId!: string;

  @ApiProperty({ type: MyReviewProductDto })
  product!: MyReviewProductDto;

  @ApiProperty()
  variantName!: string;

  @ApiProperty()
  rating!: number;

  @ApiPropertyOptional({ nullable: true })
  comment!: string | null;

  @ApiProperty()
  isHidden!: boolean;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
