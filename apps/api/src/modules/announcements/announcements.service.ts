import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { NotificationType } from '../../common/events/domain-events';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { AnnouncementAudience, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AnnouncementDto, CreateAnnouncementDto } from './dto/announcement.dto';

const ANNOUNCEMENT_SELECT = {
  id: true,
  title: true,
  body: true,
  audience: true,
  link: true,
  recipientCount: true,
  createdAt: true,
  admin: { select: { id: true, fullName: true } },
} satisfies Prisma.AnnouncementSelect;

/**
 * Điều kiện chọn người nhận theo nhóm. Không gửi cho tài khoản bị khóa và tài khoản
 * Admin; "người bán" là người có hồ sơ seller đã được duyệt.
 */
function audienceFilter(audience: AnnouncementAudience): Prisma.Sql {
  const approvedSeller = Prisma.sql`EXISTS (
    SELECT 1 FROM sellers s WHERE s.user_id = u.id AND s.status = 'APPROVED'
  )`;
  switch (audience) {
    case AnnouncementAudience.SELLERS:
      return Prisma.sql`AND ${approvedSeller}`;
    case AnnouncementAudience.CUSTOMERS:
      return Prisma.sql`AND NOT ${approvedSeller}`;
    default:
      return Prisma.empty;
  }
}

@Injectable()
export class AnnouncementsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Gửi thông báo hệ thống: ghi một dòng `notifications` cho từng người nhận
   * bằng một câu INSERT … SELECT, rồi lưu lịch sử gửi, trong cùng transaction.
   */
  async send(
    adminId: string,
    dto: CreateAnnouncementDto,
  ): Promise<AnnouncementDto> {
    const id = randomUUID();
    const link = dto.link ?? null;
    const data = JSON.stringify({ announcementId: id, link });

    return this.prisma.$transaction(async (tx) => {
      const recipientCount = await tx.$executeRaw(Prisma.sql`
        INSERT INTO notifications (user_id, type, title, body, data)
        SELECT u.id, ${NotificationType.SYSTEM_ANNOUNCEMENT}, ${dto.title}, ${dto.body}, ${data}::jsonb
        FROM users u
        WHERE u.status = 'ACTIVE'
          AND NOT EXISTS (
            SELECT 1 FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = u.id AND r.name = 'ADMIN'
          )
          ${audienceFilter(dto.audience)}
      `);

      if (recipientCount === 0) {
        throw new AppException(
          ErrorCode.NO_RECIPIENTS,
          'Không có người dùng nào thuộc nhóm nhận đã chọn',
          HttpStatus.CONFLICT,
        );
      }

      return tx.announcement.create({
        data: {
          id,
          adminId,
          title: dto.title,
          body: dto.body,
          audience: dto.audience,
          link,
          recipientCount,
        },
        select: ANNOUNCEMENT_SELECT,
      });
    });
  }

  async list(query: PageQueryDto): Promise<Paginated<AnnouncementDto>> {
    const [rows, total] = await Promise.all([
      this.prisma.announcement.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: ANNOUNCEMENT_SELECT,
      }),
      this.prisma.announcement.count(),
    ]);
    return Paginated.of(rows, query.page, query.limit, total);
  }
}
