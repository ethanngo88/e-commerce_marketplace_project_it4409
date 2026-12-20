import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { parseOptionalBoolean } from '../../../common/dto/transforms';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';

export class QueryNotificationsDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Lọc theo trạng thái đã đọc (true / false)',
    example: false,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean({ message: 'isRead phải là true hoặc false' })
  isRead?: boolean;
}
