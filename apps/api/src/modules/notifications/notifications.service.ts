import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { NotificationTypeValue } from '../../common/events/domain-events';
import { Paginated } from '../../common/pagination/paginated';
import { Role } from '../../common/auth/auth-user';
import { Prisma, UserStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MarkAllReadResponseDto,
  NotificationDto,
  UnreadCountDto,
} from './dto/notification-response.dto';
import { QueryNotificationsDto } from './dto/query-notifications.dto';

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  data: true,
  isRead: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

type NotificationRecord = Prisma.NotificationGetPayload<{
  select: typeof NOTIFICATION_SELECT;
}>;

export interface CreateNotificationInput {
  userId: string;
  type: NotificationTypeValue;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    query: QueryNotificationsDto,
  ): Promise<Paginated<NotificationDto>> {
    const { page, limit } = query;
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.isRead !== undefined ? { isRead: query.isRead } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: NOTIFICATION_SELECT,
      }),
      this.prisma.notification.count({ where }),
    ]);

    return Paginated.of(rows.map(toNotificationDto), page, limit, total);
  }

  async getUnreadCount(userId: string): Promise<UnreadCountDto> {
    const count = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { count };
  }

  async markAsRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationDto> {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: NOTIFICATION_SELECT,
    });
    if (!existing) {
      throw new AppException(
        ErrorCode.NOTIFICATION_NOT_FOUND,
        'Không tìm thấy thông báo',
        HttpStatus.NOT_FOUND,
      );
    }

    if (existing.isRead) {
      return toNotificationDto(existing);
    }

    const updated = await this.prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true },
      select: NOTIFICATION_SELECT,
    });
    return toNotificationDto(updated);
  }

  async markAllAsRead(userId: string): Promise<MarkAllReadResponseDto> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { updated: result.count };
  }

  /**
   * Tạo thông báo an toàn cho event listener (doc 03 mục 6.13):
   * lỗi khi lưu thông báo chỉ ghi log, không ném ra ngoài làm hỏng luồng chính.
   */
  async createSafe(input: CreateNotificationInput): Promise<void> {
    try {
      await this.prisma.notification.create({
        data: {
          userId: input.userId,
          type: input.type,
          title: input.title,
          body: input.body,
          ...(input.data !== undefined
            ? { data: input.data as Prisma.InputJsonValue }
            : {}),
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to create notification ${input.type} for user ${input.userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Gửi một thông báo cho mọi tài khoản Admin đang hoạt động. */
  async createForAdminsSafe(
    input: Omit<CreateNotificationInput, 'userId'>,
  ): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: {
          status: UserStatus.ACTIVE,
          userRoles: { some: { role: { name: Role.ADMIN } } },
        },
        select: { id: true },
      });
      await this.createManySafe(
        admins.map((admin) => ({ ...input, userId: admin.id })),
      );
    } catch (error) {
      this.logger.error(
        `Failed to notify admins (${input.type}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async createManySafe(inputs: CreateNotificationInput[]): Promise<void> {
    if (inputs.length === 0) {
      return;
    }
    try {
      await this.prisma.notification.createMany({
        data: inputs.map((item) => ({
          userId: item.userId,
          type: item.type,
          title: item.title,
          body: item.body,
          ...(item.data !== undefined
            ? { data: item.data as Prisma.InputJsonValue }
            : {}),
        })),
      });
    } catch (error) {
      this.logger.error(
        `Failed to create ${inputs.length} notifications: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

function toNotificationDto(record: NotificationRecord): NotificationDto {
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    body: record.body,
    data:
      record.data !== null &&
      typeof record.data === 'object' &&
      !Array.isArray(record.data)
        ? (record.data as Record<string, unknown>)
        : null,
    isRead: record.isRead,
    createdAt: record.createdAt,
  };
}
