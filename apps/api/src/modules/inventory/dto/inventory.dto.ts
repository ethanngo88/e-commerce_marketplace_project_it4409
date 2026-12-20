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
import {
  parseOptionalBoolean,
  trimOptional,
} from '../../../common/dto/transforms';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';

export class QueryInventoryDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Tìm kiếm theo tên sản phẩm, tên biến thể hoặc SKU',
    maxLength: 100,
  })
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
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
