import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  AuditAction,
  AuditTarget,
} from '../../../common/audit/audit-log.decorator';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';

function trimOptional(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export class AuditLogQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: Object.values(AuditAction) })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsIn(Object.values(AuditAction), { message: 'action không hợp lệ' })
  action?: AuditAction;

  @ApiPropertyOptional({ enum: Object.values(AuditTarget) })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsIn(Object.values(AuditTarget), { message: 'targetType không hợp lệ' })
  targetType?: AuditTarget;

  @ApiPropertyOptional({ description: 'ID đối tượng bị tác động' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsString({ message: 'targetId phải là chuỗi' })
  @MaxLength(64, { message: 'targetId tối đa 64 ký tự' })
  targetId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsUUID('all', { message: 'adminId phải là UUID hợp lệ' })
  adminId?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsDateString({}, { message: 'from phải là ngày hợp lệ theo định dạng ISO' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Transform(({ value }) => trimOptional(value))
  @IsDateString({}, { message: 'to phải là ngày hợp lệ theo định dạng ISO' })
  to?: string;
}

export class AuditLogAdminDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  fullName!: string;

  @ApiProperty()
  email!: string;
}

export class AuditLogItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(AuditAction) })
  action!: string;

  @ApiProperty({ enum: Object.values(AuditTarget) })
  targetType!: string;

  @ApiPropertyOptional({ nullable: true })
  targetId!: string | null;

  @ApiPropertyOptional({ nullable: true, type: Object })
  details!: unknown;

  @ApiPropertyOptional({ nullable: true })
  ip!: string | null;

  @ApiProperty({ type: AuditLogAdminDto })
  admin!: AuditLogAdminDto;

  @ApiProperty()
  createdAt!: Date;
}
