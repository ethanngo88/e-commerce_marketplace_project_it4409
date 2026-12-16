import {
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import {
  MarkAllReadResponseDto,
  NotificationDto,
  UnreadCountDto,
} from './dto/notification-response.dto';
import { QueryNotificationsDto } from './dto/query-notifications.dto';
import { NotificationsService } from './notifications.service';

const notificationIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID thông báo phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách thông báo của người dùng hiện tại' })
  @ApiResponse({ status: 200, type: [NotificationDto] })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: QueryNotificationsDto,
  ): Promise<Paginated<NotificationDto>> {
    return this.notifications.list(userId, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Số lượng thông báo chưa đọc' })
  @ApiResponse({ status: 200, type: UnreadCountDto })
  getUnreadCount(@CurrentUser('id') userId: string): Promise<UnreadCountDto> {
    return this.notifications.getUnreadCount(userId);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Đánh dấu tất cả thông báo là đã đọc' })
  @ApiResponse({ status: 200, type: MarkAllReadResponseDto })
  markAllAsRead(
    @CurrentUser('id') userId: string,
  ): Promise<MarkAllReadResponseDto> {
    return this.notifications.markAllAsRead(userId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Đánh dấu một thông báo là đã đọc' })
  @ApiResponse({ status: 200, type: NotificationDto })
  @ApiResponse({ status: 404, description: 'NOTIFICATION_NOT_FOUND' })
  markAsRead(
    @CurrentUser('id') userId: string,
    @Param('id', notificationIdPipe) notificationId: string,
  ): Promise<NotificationDto> {
    return this.notifications.markAsRead(userId, notificationId);
  }
}
