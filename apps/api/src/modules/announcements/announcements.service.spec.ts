import { HttpStatus } from '@nestjs/common';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { AnnouncementAudience, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AnnouncementsService } from './announcements.service';

describe('AnnouncementsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: AnnouncementsService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      (fn: (tx: PrismaService) => unknown) => fn(prisma),
    );
    service = new AnnouncementsService(prisma);
  });

  function sqlOf(call: unknown[]): Prisma.Sql {
    return call[0] as Prisma.Sql;
  }

  it('should insert one notification per recipient and store the history', async () => {
    prisma.$executeRaw.mockResolvedValue(3);
    prisma.announcement.create.mockImplementation(
      (args) =>
        ({ ...args.data, admin: { id: 'admin-1', fullName: 'QTV' } }) as never,
    );

    const result = await service.send('admin-1', {
      title: 'Bảo trì',
      body: 'Hệ thống bảo trì lúc 23:00',
      audience: AnnouncementAudience.ALL,
      link: '/products',
    });

    expect(result.recipientCount).toBe(3);
    const sql = sqlOf(prisma.$executeRaw.mock.calls[0]);
    expect(sql.sql).toContain('INSERT INTO notifications');
    expect(sql.sql).toContain("r.name = 'ADMIN'");
    expect(sql.sql).toContain("u.status = 'ACTIVE'");
    expect(sql.sql).not.toContain('sellers s');
    expect(sql.values).toContain('SYSTEM_ANNOUNCEMENT');
    const data = JSON.parse(sql.values[3] as string) as Record<string, unknown>;
    expect(data).toEqual({ announcementId: result.id, link: '/products' });
    expect(prisma.announcement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          adminId: 'admin-1',
          recipientCount: 3,
          link: '/products',
        }) as unknown,
      }),
    );
  });

  it.each([
    [AnnouncementAudience.SELLERS, 'AND EXISTS ( SELECT 1 FROM sellers'],
    [AnnouncementAudience.CUSTOMERS, 'AND NOT EXISTS ( SELECT 1 FROM sellers'],
  ])('should filter recipients for %s', async (audience, fragment) => {
    prisma.$executeRaw.mockResolvedValue(1);
    prisma.announcement.create.mockResolvedValue({} as never);

    await service.send('admin-1', { title: 't', body: 'b', audience });

    const sql = sqlOf(prisma.$executeRaw.mock.calls[0]).sql;
    expect(sql).toContain("s.status = 'APPROVED'");
    expect(sql.replace(/\s+/g, ' ')).toContain(fragment);
  });

  it('should refuse to send when nobody matches the audience', async () => {
    prisma.$executeRaw.mockResolvedValue(0);

    const error = await service
      .send('admin-1', {
        title: 't',
        body: 'b',
        audience: AnnouncementAudience.SELLERS,
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(ErrorCode.NO_RECIPIENTS);
    expect((error as AppException).getStatus()).toBe(HttpStatus.CONFLICT);
    expect(prisma.announcement.create).not.toHaveBeenCalled();
  });
});
