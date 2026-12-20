import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  INTERNAL_PATH_MESSAGE,
  INTERNAL_PATH_PATTERN,
} from '../../../common/validators/internal-path';
import { AnnouncementAudience } from '../../../generated/prisma/client';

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

export class CreateAnnouncementDto {
  @ApiProperty({ maxLength: 120, example: 'Bảo trì hệ thống 23:00 tối nay' })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Tiêu đề phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề' })
  @MaxLength(120, { message: 'Tiêu đề tối đa 120 ký tự' })
  title!: string;

  @ApiProperty({ maxLength: 1000 })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Nội dung phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập nội dung' })
  @MaxLength(1000, { message: 'Nội dung tối đa 1000 ký tự' })
  body!: string;

  @ApiProperty({ enum: AnnouncementAudience })
  @IsEnum(AnnouncementAudience, {
    message: 'Đối tượng nhận phải là ALL, CUSTOMERS hoặc SELLERS',
  })
  audience!: AnnouncementAudience;

  @ApiPropertyOptional({ maxLength: 300, example: '/products' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'Đường dẫn phải là chuỗi' })
  @MaxLength(300, { message: 'Đường dẫn tối đa 300 ký tự' })
  @Matches(INTERNAL_PATH_PATTERN, {
    message: `Đường dẫn ${INTERNAL_PATH_MESSAGE}`,
  })
  link?: string;
}

export class AnnouncementAdminDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  fullName!: string;
}

export class AnnouncementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ enum: AnnouncementAudience })
  audience!: AnnouncementAudience;

  @ApiPropertyOptional({ nullable: true })
  link!: string | null;

  @ApiProperty({ description: 'Số người đã nhận thông báo' })
  recipientCount!: number;

  @ApiProperty({ type: AnnouncementAdminDto })
  admin!: AnnouncementAdminDto;

  @ApiProperty()
  createdAt!: Date;
}
