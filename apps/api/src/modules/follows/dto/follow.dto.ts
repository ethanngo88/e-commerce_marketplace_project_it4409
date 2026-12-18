import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class FollowStatusDto {
  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiProperty({ example: true })
  following!: boolean;

  @ApiProperty({ example: 128 })
  followerCount!: number;

  @ApiProperty({
    description:
      'Cửa hàng của chính người đang xem: frontend ẩn nút theo dõi và nhắn tin',
  })
  isOwnStore!: boolean;
}

export class FollowedStoreDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  logoUrl!: string | null;

  @ApiProperty({ description: 'Số sản phẩm đang bán' })
  productCount!: number;

  @ApiProperty()
  followerCount!: number;

  @ApiProperty({ description: 'Thời điểm bắt đầu theo dõi' })
  followedAt!: Date;
}

export class StoreFollowerDto {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  fullName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty()
  followedAt!: Date;
}
