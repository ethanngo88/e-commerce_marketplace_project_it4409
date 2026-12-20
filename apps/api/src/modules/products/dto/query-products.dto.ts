import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  parseOptionalBoolean,
  parseOptionalNumber,
  trimOptional,
} from '../../../common/dto/transforms';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';

/**
 * Giới hạn trên cho minPrice/maxPrice: tổng một đơn dưới 2 tỷ đồng (doc 04 mục 1).
 * Giá trị lớn hơn kiểu INT của PostgreSQL làm truy vấn lỗi và API trả 500.
 */
const MAX_PRICE_FILTER = 2_000_000_000;

export enum ProductSort {
  NEWEST = 'newest',
  PRICE_ASC = 'price_asc',
  PRICE_DESC = 'price_desc',
  BEST_SELLING = 'best_selling',
  RATING = 'rating',
}

export class QueryProductsDto extends PageQueryDto {
  @ApiPropertyOptional({
    description:
      'Từ khóa tìm kiếm trên tên sản phẩm (không phân biệt hoa thường và dấu)',
    maxLength: 100,
    example: 'ao thun',
  })
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo slug danh mục (bao gồm cả danh mục con)',
    example: 'thoi-trang-nam',
  })
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsOptional()
  @IsString({ message: 'categorySlug phải là chuỗi ký tự' })
  @MaxLength(150, { message: 'categorySlug tối đa 150 ký tự' })
  categorySlug?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo slug của store',
    example: 'minh-an-fashion',
  })
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsOptional()
  @IsString({ message: 'storeSlug phải là chuỗi ký tự' })
  @MaxLength(255, { message: 'storeSlug tối đa 255 ký tự' })
  storeSlug?: string;

  @ApiPropertyOptional({
    description: 'Giá tối thiểu (VND, so với minPrice của sản phẩm)',
    minimum: 0,
    example: 100000,
  })
  @Transform(({ value }: { value: unknown }) => parseOptionalNumber(value))
  @IsOptional()
  @IsInt({ message: 'minPrice phải là số nguyên' })
  @Min(0, { message: 'minPrice không được âm' })
  @Max(MAX_PRICE_FILTER, { message: 'minPrice tối đa là 2.000.000.000' })
  minPrice?: number;

  @ApiPropertyOptional({
    description: 'Giá tối đa (VND, so với minPrice của sản phẩm)',
    minimum: 0,
    example: 500000,
  })
  @Transform(({ value }: { value: unknown }) => parseOptionalNumber(value))
  @IsOptional()
  @IsInt({ message: 'maxPrice phải là số nguyên' })
  @Min(0, { message: 'maxPrice không được âm' })
  @Max(MAX_PRICE_FILTER, { message: 'maxPrice tối đa là 2.000.000.000' })
  maxPrice?: number;

  @ApiPropertyOptional({
    description: 'Rating trung bình tối thiểu (1–5)',
    minimum: 1,
    maximum: 5,
    example: 4,
  })
  @Transform(({ value }: { value: unknown }) => parseOptionalNumber(value))
  @IsOptional()
  @IsNumber(
    { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 },
    { message: 'minRating phải là số hợp lệ' },
  )
  @Min(1, { message: 'minRating tối thiểu là 1' })
  @Max(5, { message: 'minRating tối đa là 5' })
  minRating?: number;

  @ApiPropertyOptional({
    description: 'Chỉ lấy sản phẩm còn hàng (true)',
    example: true,
  })
  @Transform(({ value }: { value: unknown }) => parseOptionalBoolean(value))
  @IsOptional()
  @IsBoolean({ message: 'inStock phải là true hoặc false' })
  inStock?: boolean;

  @ApiPropertyOptional({
    enum: ProductSort,
    default: ProductSort.NEWEST,
    description: 'Kiểu sắp xếp',
  })
  @Transform(({ value }: { value: unknown }) => {
    const cleaned = trimOptional(value);
    return cleaned === undefined ? ProductSort.NEWEST : cleaned;
  })
  @IsOptional()
  @IsEnum(ProductSort, {
    message:
      'sort phải là một trong các giá trị: newest, price_asc, price_desc, best_selling, rating',
  })
  sort: ProductSort = ProductSort.NEWEST;
}
