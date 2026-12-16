import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_PAGE } from '../../../common/pagination/paginated';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';

function trimOrUndefined(value: unknown): unknown {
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

export class QueryInventoryDto {
  @ApiPropertyOptional({
    description: 'Tìm kiếm theo tên sản phẩm, tên biến thể hoặc SKU',
    maxLength: 100,
  })
  @Transform(({ value }: { value: unknown }) => trimOrUndefined(value))
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({
    description: 'Chỉ lọc các biến thể có tồn kho <= ngưỡng cảnh báo (true)',
  })
  @Transform(({ value }: { value: unknown }) => parseOptionalBoolean(value))
  @IsOptional()
  @IsBoolean({ message: 'lowStock phải là true hoặc false' })
  lowStock?: boolean;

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

export class UpdateInventoryDto {
  @ApiPropertyOptional({
    description: 'Số lượng tồn kho mới',
    minimum: 0,
    maximum: 1_000_000,
    example: 50,
  })
  @IsOptionalNotNull()
  @IsInt({ message: 'Số lượng tồn kho phải là số nguyên' })
  @Min(0, { message: 'Số lượng tồn kho không được âm' })
  @Max(1_000_000, { message: 'Số lượng tồn kho tối đa là 1.000.000' })
  quantity?: number;

  @ApiPropertyOptional({
    description: 'Ngưỡng cảnh báo sắp hết hàng',
    minimum: 0,
    maximum: 100_000,
    example: 5,
  })
  @IsOptionalNotNull()
  @IsInt({ message: 'Ngưỡng cảnh báo phải là số nguyên' })
  @Min(0, { message: 'Ngưỡng cảnh báo không được âm' })
  @Max(100_000, { message: 'Ngưỡng cảnh báo tối đa là 100.000' })
  lowStockThreshold?: number;
}

export class InventoryItemDto {
  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  variantName!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  lowStockThreshold!: number;
}

export class InventoryUpdateResponseDto {
  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  lowStockThreshold!: number;

  @ApiProperty()
  updatedAt!: Date;
}
