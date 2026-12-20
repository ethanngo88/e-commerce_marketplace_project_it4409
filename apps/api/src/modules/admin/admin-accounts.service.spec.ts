import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { Role } from '../../common/auth/auth-user';
import { SellerStatus, UserStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BannedUsersService } from '../auth/banned-users.service';
import { TokenService } from '../auth/token.service';
import { AdminAccountsService } from './admin-accounts.service';
import {
  AdminSellersQueryDto,
  AdminUsersQueryDto,
} from './dto/admin-query.dto';

describe('AdminAccountsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tokens: jest.Mocked<Pick<TokenService, 'revokeAllForUser'>>;
  let bannedUsers: jest.Mocked<
    Pick<BannedUsersService, 'markBanned' | 'clear'>
  >;
  let service: AdminAccountsService;

  const sampleUserRecord = {
    id: 'user-2',
    email: 'customer@example.com',
    fullName: 'Nguyen Van A',
    phone: '0912345678',
    avatarUrl: null,
    status: UserStatus.ACTIVE,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    userRoles: [{ role: { name: Role.CUSTOMER } }],
    seller: null,
  };

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation((async (fn: unknown) => {
      if (typeof fn === 'function') {
        return (fn as (tx: PrismaService) => Promise<unknown>)(prisma);
      }
      return [];
    }) as never);
    tokens = { revokeAllForUser: jest.fn().mockResolvedValue(undefined) };
    bannedUsers = {
      markBanned: jest.fn().mockResolvedValue(undefined),
      clear: jest.fn().mockResolvedValue(undefined),
    };
    service = new AdminAccountsService(
      prisma,
      tokens as unknown as TokenService,
      bannedUsers as unknown as BannedUsersService,
    );
  });

  describe('users management', () => {
    it('should list users with search, role, and status filters', async () => {
      prisma.user.findMany.mockResolvedValue([sampleUserRecord as never]);
      prisma.user.count.mockResolvedValue(1);
      prisma.$queryRaw.mockResolvedValue([]);

      const query = Object.assign(new AdminUsersQueryDto(), {
        q: 'customer',
        role: Role.CUSTOMER,
        status: UserStatus.ACTIVE,
        page: 1,
        limit: 20,
      });
      const res = await service.listUsers(query);

      expect(res.data).toHaveLength(1);
      expect(res.data[0].roles).toEqual([Role.CUSTOMER]);
      expect(res.meta.total).toBe(1);
    });

    it('should return user detail with orderCount and seller info', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...sampleUserRecord,
        _count: { orders: 3 },
        seller: {
          id: 'seller-1',
          businessName: 'Shop A',
          phone: '0900000001',
          status: SellerStatus.APPROVED,
          store: { name: 'Store A', slug: 'store-a' },
        },
      } as never);

      const detail = await service.getUserDetail('user-2');
      expect(detail.orderCount).toBe(3);
      expect(detail.seller?.storeSlug).toBe('store-a');
    });

    it('should throw 404 USER_NOT_FOUND when user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getUserDetail('missing')).rejects.toMatchObject({
        code: 'USER_NOT_FOUND',
        status: 404,
      });
    });

    it('should reject banning own admin account with 400 CANNOT_BAN_SELF', async () => {
      await expect(
        service.updateUserStatus('admin-1', 'admin-1', {
          status: UserStatus.BANNED,
        }),
      ).rejects.toMatchObject({
        code: 'CANNOT_BAN_SELF',
        status: 400,
      });
    });

    it('should ban user and revoke all refresh tokens in transaction', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-2' } as never);
      prisma.user.update.mockResolvedValue({
        ...sampleUserRecord,
        status: UserStatus.BANNED,
      } as never);

      const updated = await service.updateUserStatus('admin-1', 'user-2', {
        status: UserStatus.BANNED,
      });

      expect(updated.status).toBe(UserStatus.BANNED);
      expect(tokens.revokeAllForUser).toHaveBeenCalledWith('user-2', prisma);
      // Chặn luôn access token còn hạn (JwtAuthGuard đọc danh sách này).
      expect(bannedUsers.markBanned).toHaveBeenCalledWith('user-2');
    });

    it('should unban user without revoking tokens', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-2' } as never);
      prisma.user.update.mockResolvedValue(sampleUserRecord as never);

      const updated = await service.updateUserStatus('admin-1', 'user-2', {
        status: UserStatus.ACTIVE,
      });

      expect(updated.status).toBe(UserStatus.ACTIVE);
      expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
      expect(bannedUsers.clear).toHaveBeenCalledWith('user-2');
    });
  });

  describe('sellers management', () => {
    it('should list sellers and return seller detail', async () => {
      prisma.seller.findMany.mockResolvedValue([
        {
          id: 'seller-1',
          userId: 'user-2',
          businessName: 'Shop A',
          phone: '0911111111',
          taxCode: null,
          status: SellerStatus.PENDING,
          rejectionReason: null,
          approvedAt: null,
          createdAt: new Date(),
          store: {
            id: 'store-1',
            name: 'Store A',
            slug: 'store-a',
            logoUrl: null,
          },
          user: {
            id: 'user-2',
            email: 's@example.com',
            fullName: 'S',
            status: UserStatus.ACTIVE,
          },
        } as never,
      ]);
      prisma.seller.count.mockResolvedValue(1);
      prisma.$queryRaw.mockResolvedValue([]);

      const list = await service.listSellers(
        Object.assign(new AdminSellersQueryDto(), {
          status: SellerStatus.PENDING,
          q: 'Shop',
        }),
      );
      expect(list.data).toHaveLength(1);

      prisma.seller.findUnique.mockResolvedValue({
        id: 'seller-1',
        userId: 'user-2',
        businessName: 'Shop A',
        phone: '0911111111',
        taxCode: null,
        status: SellerStatus.PENDING,
        rejectionReason: null,
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        store: {
          id: 'store-1',
          name: 'Store A',
          slug: 'store-a',
          description: 'Desc',
          logoUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { products: 5 },
        },
        user: {
          id: 'user-2',
          email: 's@example.com',
          fullName: 'S',
          phone: '0911111111',
          status: UserStatus.ACTIVE,
          createdAt: new Date(),
        },
      } as never);

      const detail = await service.getSellerDetail('seller-1');
      expect(detail.store?.productCount).toBe(5);
    });

    it('should throw 404 SELLER_NOT_FOUND when seller missing', async () => {
      prisma.seller.findUnique.mockResolvedValue(null);
      await expect(service.getSellerDetail('missing')).rejects.toMatchObject({
        code: 'SELLER_NOT_FOUND',
        status: 404,
      });
    });
  });
});
