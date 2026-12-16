import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class AddCartItemDto {
  @ApiProperty({ format: 'uuid', description: 'ID biến thể sản phẩm' })
  @IsUUID('4', { message: 'variantId phải là UUID hợp lệ' })
  variantId!: string;

  @ApiProperty({ minimum: 1, maximum: 1000, example: 1 })
  @IsInt({ message: 'Số lượng phải là số nguyên' })
  @Min(1, { message: 'Số lượng tối thiểu là 1' })
  @Max(1000, { message: 'Số lượng tối đa là 1.000' })
  quantity!: number;
}

export class UpdateCartItemDto {
  @ApiProperty({ minimum: 1, maximum: 1000, example: 2 })
  @IsInt({ message: 'Số lượng phải là số nguyên' })
  @Min(1, { message: 'Số lượng tối thiểu là 1' })
  @Max(1000, { message: 'Số lượng tối đa là 1.000' })
  quantity!: number;
}

export class CartStoreDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;
}

export class CartItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  productSlug!: string;

  @ApiProperty()
  variantName!: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiProperty()
  unitPrice!: number;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  lineTotal!: number;

  @ApiProperty()
  stock!: number;

  @ApiProperty()
  available!: boolean;
}

export class CartGroupDto {
  @ApiProperty({ type: CartStoreDto })
  store!: CartStoreDto;

  @ApiProperty({ type: [CartItemDto] })
  items!: CartItemDto[];
}

export class CartDto {
  @ApiProperty()
  itemCount!: number;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty({ type: [CartGroupDto] })
  groups!: CartGroupDto[];
}
