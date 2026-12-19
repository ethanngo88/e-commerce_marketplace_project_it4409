import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuditAction,
  AuditLog,
  AuditTarget,
} from '../../common/audit/audit-log.decorator';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { AnnouncementsService } from './announcements.service';
import { AnnouncementDto, CreateAnnouncementDto } from './dto/announcement.dto';

@ApiTags('Admin Announcements')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/announcements')
export class AdminAnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  @ApiOperation({ summary: 'Lịch sử thông báo hệ thống đã gửi' })
  @ApiResponse({ status: 200, type: [AnnouncementDto] })
  list(@Query() query: PageQueryDto): Promise<Paginated<AnnouncementDto>> {
    return this.announcements.list(query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  // Mỗi lần gửi ghi một dòng thông báo cho mọi người nhận: giới hạn chặt hơn mức chung.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @AuditLog({
    action: AuditAction.ANNOUNCEMENT_SENT,
    targetType: AuditTarget.ANNOUNCEMENT,
  })
  @ApiOperation({
    summary: 'Gửi thông báo hệ thống tới mọi người, khách hàng hoặc người bán',
  })
  @ApiResponse({ status: 201, type: AnnouncementDto })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  @ApiResponse({ status: 409, description: 'NO_RECIPIENTS' })
  send(
    @CurrentUser('id') adminId: string,
    @Body() dto: CreateAnnouncementDto,
  ): Promise<AnnouncementDto> {
    return this.announcements.send(adminId, dto);
  }
}
