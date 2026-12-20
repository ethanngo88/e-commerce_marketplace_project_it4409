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
import {
  parseOptionalNumber,
  trimNullable,
} from '../../../common/dto/transforms';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';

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
  @Transform(({ value }: { value: unknown }) => trimNullable(value))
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
  @Transform(({ value }: { value: unknown }) => trimNullable(value))
  @IsString({ message: 'Nội dung đánh giá phải là chuỗi ký tự' })
  @MaxLength(1000, { message: 'Nội dung đánh giá tối đa 1.000 ký tự' })
  comment?: string | null;
}

export class QueryProductReviewsDto extends PageQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @Transform(({ value }: { value: unknown }) => parseOptionalNumber(value))
  @IsOptional()
  @IsInt({ message: 'rating phải là số nguyên từ 1 đến 5' })
  @Min(1, { message: 'rating tối thiểu là 1' })
  @Max(5, { message: 'rating tối đa là 5' })
  rating?: number;
}

export class QueryMyReviewsDto extends PageQueryDto {}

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
