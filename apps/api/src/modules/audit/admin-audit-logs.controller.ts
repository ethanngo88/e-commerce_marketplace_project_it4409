import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/auth/auth-user';
import { Roles } from '../../common/decorators/roles.decorator';
import { Paginated } from '../../common/pagination/paginated';
import { AuditService } from './audit.service';
import { AuditLogItemDto, AuditLogQueryDto } from './dto/audit-log.dto';

@ApiTags('Admin Audit Logs')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/audit-logs')
export class AdminAuditLogsController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({ summary: 'Nhật ký thao tác của Admin, mới nhất trước' })
  @ApiResponse({ status: 200, type: [AuditLogItemDto] })
  list(@Query() query: AuditLogQueryDto): Promise<Paginated<AuditLogItemDto>> {
    return this.audit.list(query);
  }
}
