import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserStatus } from '../../../generated/prisma/client';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimOptional(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export enum AdminProductTargetStatus {
  BANNED = 'BANNED',
  HIDDEN = 'HIDDEN',
}

export class UpdateUserStatusDto {
  @ApiProperty({ enum: UserStatus, example: UserStatus.BANNED })
  @IsEnum(UserStatus, { message: 'status phải là ACTIVE hoặc BANNED' })
  status!: UserStatus;
}

export class UpdateAdminProductStatusDto {
  @ApiProperty({
    enum: AdminProductTargetStatus,
    example: AdminProductTargetStatus.BANNED,
  })
  @IsEnum(AdminProductTargetStatus, {
    message: 'status chỉ chấp nhận BANNED (cấm) hoặc HIDDEN (gỡ cấm)',
  })
  status!: AdminProductTargetStatus;

  @ApiPropertyOptional({ example: 'Sản phẩm vi phạm chính sách sàn' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'reason phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'Lý do tối đa 500 ký tự' })
  reason?: string;
}

export class UpdateReviewVisibilityDto {
  @ApiProperty({ example: true })
  @IsBoolean({ message: 'isHidden phải là kiểu boolean' })
  isHidden!: boolean;
}

export class AdminCancelSellerOrderDto {
  @ApiProperty({ example: 'Người bán không giao hàng đúng cam kết' })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Lý do hủy đơn là bắt buộc' })
  @MinLength(2, { message: 'Lý do hủy đơn phải từ 2 ký tự trở lên' })
  @MaxLength(500, { message: 'Lý do hủy đơn tối đa 500 ký tự' })
  reason!: string;
}

export class AdminRefundPaymentDto {
  @ApiPropertyOptional({ example: 'Đã chuyển khoản hoàn tiền qua ngân hàng' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'note phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'Ghi chú hoàn tiền tối đa 500 ký tự' })
  note?: string;
}

export class AdminResolveRefundDto extends AdminRefundPaymentDto {
  @ApiProperty({
    example: true,
    description:
      'Kết quả tra cứu trên cổng VNPay: true nếu đã hoàn, false nếu chưa hoàn',
  })
  @IsBoolean({ message: 'succeeded phải là kiểu boolean' })
  succeeded!: boolean;
}
