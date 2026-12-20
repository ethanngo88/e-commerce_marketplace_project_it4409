import { mockDeep, DeepMockProxy } from 'jest-mock-extended';
import { NotificationType } from '../../common/events/domain-events';
import { PrismaService } from '../../prisma/prisma.service';
import { QueryNotificationsDto } from './dto/query-notifications.dto';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: NotificationsService;

  const sampleRecord = {
    id: 'notif-1',
    type: NotificationType.SELLER_APPROVED,
    title: 'Hồ sơ người bán đã được duyệt',
    body: 'Chúc mừng!',
    data: { sellerId: 'seller-1' },
    isRead: false,
    createdAt: new Date('2026-11-29T10:00:00.000Z'),
  };

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    service = new NotificationsService(prisma);
  });

  describe('list', () => {
    it('should return paginated notifications filtered by isRead', async () => {
      prisma.notification.findMany.mockResolvedValue([sampleRecord as never]);
      prisma.notification.count.mockResolvedValue(1);

      const query = Object.assign(new QueryNotificationsDto(), {
        isRead: false,
        page: 1,
        limit: 10,
      });
      const result = await service.list('user-1', query);

      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe('notif-1');
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1', isRead: false },
          skip: 0,
          take: 10,
        }),
      );
    });
  });

  describe('createForAdminsSafe', () => {
    const input = {
      type: NotificationType.ADMIN_REFUND_REQUIRED,
      title: 'Cần hoàn tiền',
      body: 'Đơn bị hủy',
      data: { orderCode: 'ORD-1' },
    };

    it('should write one notification for each active admin', async () => {
      prisma.user.findMany.mockResolvedValue([
        { id: 'admin-1' },
        { id: 'admin-2' },
      ] as never);

      await service.createForAdminsSafe(input);

      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          userRoles: { some: { role: { name: 'ADMIN' } } },
        },
        select: { id: true },
      });
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          { ...input, userId: 'admin-1' },
          { ...input, userId: 'admin-2' },
        ],
      });
    });

    it('should not break the main flow when the database fails', async () => {
      prisma.user.findMany.mockRejectedValue(new Error('db down'));
      await expect(service.createForAdminsSafe(input)).resolves.toBeUndefined();
    });
  });

  describe('getUnreadCount', () => {
    it('should return unread notification count for current user', async () => {
      prisma.notification.count.mockResolvedValue(4);

      const result = await service.getUnreadCount('user-1');

      expect(result).toEqual({ count: 4 });
      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { userId: 'user-1', isRead: false },
      });
    });
  });

  describe('markAsRead', () => {
    it('should mark unread notification as read', async () => {
      prisma.notification.findFirst.mockResolvedValue(sampleRecord as never);
      prisma.notification.update.mockResolvedValue({
        ...sampleRecord,
        isRead: true,
      } as never);

      const result = await service.markAsRead('user-1', 'notif-1');

      expect(result.isRead).toBe(true);
      expect(prisma.notification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'notif-1' },
          data: { isRead: true },
        }),
      );
    });

    it('should return immediately without updating if already read', async () => {
      prisma.notification.findFirst.mockResolvedValue({
        ...sampleRecord,
        isRead: true,
      } as never);

      const result = await service.markAsRead('user-1', 'notif-1');

      expect(result.isRead).toBe(true);
      expect(prisma.notification.update).not.toHaveBeenCalled();
    });

    it('should throw 404 NOTIFICATION_NOT_FOUND for missing or foreign notification (IDOR)', async () => {
      prisma.notification.findFirst.mockResolvedValue(null);

      await expect(
        service.markAsRead('user-2', 'notif-1'),
      ).rejects.toMatchObject({
        code: 'NOTIFICATION_NOT_FOUND',
        status: 404,
      });
    });
  });

  describe('markAllAsRead', () => {
    it('should update all unread notifications and return updated count', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 5 });

      const result = await service.markAllAsRead('user-1');

      expect(result).toEqual({ updated: 5 });
      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', isRead: false },
        data: { isRead: true },
      });
    });
  });

  describe('createSafe & createManySafe', () => {
    it('should persist notification and swallow DB errors without throwing', async () => {
      prisma.notification.create.mockResolvedValueOnce(sampleRecord as never);
      await service.createSafe({
        userId: 'user-1',
        type: NotificationType.SELLER_APPROVED,
        title: 'Title',
        body: 'Body',
        data: { sellerId: 'seller-1' },
      });
      expect(prisma.notification.create).toHaveBeenCalledTimes(1);

      prisma.notification.create.mockRejectedValueOnce(new Error('DB down'));
      await expect(
        service.createSafe({
          userId: 'user-1',
          type: NotificationType.PAYMENT_FAILED,
          title: 'Fail',
          body: 'Body',
        }),
      ).resolves.toBeUndefined();
    });

    it('should batch insert notifications and ignore empty list or DB failure', async () => {
      await service.createManySafe([]);
      expect(prisma.notification.createMany).not.toHaveBeenCalled();

      prisma.notification.createMany.mockResolvedValueOnce({ count: 2 });
      await service.createManySafe([
        {
          userId: 'seller-1',
          type: NotificationType.ORDER_NEW,
          title: 'Order 1',
          body: 'Body 1',
        },
        {
          userId: 'seller-2',
          type: NotificationType.ORDER_NEW,
          title: 'Order 2',
          body: 'Body 2',
        },
      ]);
      expect(prisma.notification.createMany).toHaveBeenCalledTimes(1);

      prisma.notification.createMany.mockRejectedValueOnce(
        new Error('DB error'),
      );
      await expect(
        service.createManySafe([
          {
            userId: 'seller-1',
            type: NotificationType.ORDER_NEW,
            title: 'Order 3',
            body: 'Body 3',
          },
        ]),
      ).resolves.toBeUndefined();
    });
  });
});
