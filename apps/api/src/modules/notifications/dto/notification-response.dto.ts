import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class NotificationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'SELLER_APPROVED' })
  type!: string;

  @ApiProperty({ example: 'Hồ sơ người bán đã được duyệt' })
  title!: string;

  @ApiProperty({ example: 'Cửa hàng của bạn đã sẵn sàng đăng bán sản phẩm.' })
  body!: string;

  @ApiPropertyOptional({ nullable: true, type: Object })
  data!: Record<string, unknown> | null;

  @ApiProperty({ example: false })
  isRead!: boolean;

  @ApiProperty()
  createdAt!: Date;
}

export class UnreadCountDto {
  @ApiProperty({ example: 3 })
  count!: number;
}

export class MarkAllReadResponseDto {
  @ApiProperty({ example: 3 })
  updated!: number;
}
