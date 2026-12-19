import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type {
  AuditAction,
  AuditTarget,
} from '../../common/audit/audit-log.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogItemDto, AuditLogQueryDto } from './dto/audit-log.dto';

export interface AuditEntry {
  adminId: string;
  action: AuditAction;
  targetType: AuditTarget;
  targetId?: string | null;
  details?: Record<string, unknown> | null;
  ip?: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ghi một dòng nhật ký. Lỗi ghi chỉ được log lại, không làm hỏng thao tác
   * của Admin vốn đã thành công.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: entry.adminId,
          action: entry.action,
          targetType: entry.targetType,
          targetId: entry.targetId?.slice(0, 64) ?? null,
          details:
            entry.details === null || entry.details === undefined
              ? Prisma.DbNull
              : (entry.details as Prisma.InputJsonValue),
          ip: entry.ip?.slice(0, 64) ?? null,
        },
      });
    } catch (error) {
      this.logger.error(
        `Không ghi được nhật ký ${entry.action} ${entry.targetType}/${entry.targetId ?? '-'}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async list(query: AuditLogQueryDto): Promise<Paginated<AuditLogItemDto>> {
    const createdAt: Prisma.DateTimeFilter = {};
    if (query.from) {
      createdAt.gte = new Date(`${query.from.slice(0, 10)}T00:00:00.000Z`);
    }
    if (query.to) {
      createdAt.lt = new Date(
        new Date(`${query.to.slice(0, 10)}T00:00:00.000Z`).getTime() + DAY_MS,
      );
    }
    if (
      createdAt.gte instanceof Date &&
      createdAt.lt instanceof Date &&
      createdAt.gte.getTime() >= createdAt.lt.getTime()
    ) {
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        'Ngày bắt đầu không được lớn hơn ngày kết thúc',
        HttpStatus.BAD_REQUEST,
        [{ field: 'from', message: 'from không được lớn hơn to' }],
      );
    }

    const where: Prisma.AdminAuditLogWhereInput = {
      action: query.action,
      targetType: query.targetType,
      targetId: query.targetId,
      adminId: query.adminId,
      ...(query.from || query.to ? { createdAt } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          admin: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return Paginated.of(
      rows.map((row) => ({
        id: row.id,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        details: row.details,
        ip: row.ip,
        admin: row.admin,
        createdAt: row.createdAt,
      })),
      query.page,
      query.limit,
      total,
    );
  }
}
