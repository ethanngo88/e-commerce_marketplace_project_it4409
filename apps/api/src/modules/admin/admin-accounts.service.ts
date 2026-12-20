import { HttpStatus, Injectable } from '@nestjs/common';
import { Role } from '../../common/auth/auth-user';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { findIdsIgnoringAccents } from '../../common/utils/text-search';
import { Prisma, UserStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BannedUsersService } from '../auth/banned-users.service';
import { TokenService } from '../auth/token.service';
import { UpdateUserStatusDto } from './dto/admin-action.dto';
import {
  AdminSellersQueryDto,
  AdminUsersQueryDto,
} from './dto/admin-query.dto';
import {
  AdminSellerDetailDto,
  AdminSellerSummaryDto,
  AdminUserDetailDto,
  AdminUserItemDto,
} from './dto/admin-response.dto';

const ADMIN_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  avatarUrl: true,
  status: true,
  createdAt: true,
  userRoles: { select: { role: { select: { name: true } } } },
  seller: { select: { status: true } },
} satisfies Prisma.UserSelect;

type AdminUserRecord = Prisma.UserGetPayload<{
  select: typeof ADMIN_USER_SELECT;
}>;

/** Người dùng và người bán (doc 05 mục 14.1, 14.2). */
@Injectable()
export class AdminAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly bannedUsers: BannedUsersService,
  ) {}

  async listUsers(
    query: AdminUsersQueryDto,
  ): Promise<Paginated<AdminUserItemDto>> {
    const { page, limit } = query;
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.role
        ? { userRoles: { some: { role: { name: query.role } } } }
        : {}),
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { fullName: { contains: query.q, mode: 'insensitive' } },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`users u`,
                    id: Prisma.sql`u.id`,
                    createdAt: Prisma.sql`u.created_at`,
                    columns: [Prisma.sql`u.full_name`],
                  }),
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: ADMIN_USER_SELECT,
      }),
      this.prisma.user.count({ where }),
    ]);

    return Paginated.of(rows.map(toAdminUserItem), page, limit, total);
  }

  async getUserDetail(userId: string): Promise<AdminUserDetailDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...ADMIN_USER_SELECT,
        _count: { select: { orders: true } },
        seller: {
          select: {
            id: true,
            businessName: true,
            phone: true,
            status: true,
            store: { select: { name: true, slug: true } },
          },
        },
      },
    });
    if (!user) {
      throw userNotFound();
    }

    return {
      ...toAdminUserItem(user),
      orderCount: user._count.orders,
      seller: user.seller
        ? {
            id: user.seller.id,
            businessName: user.seller.businessName,
            phone: user.seller.phone,
            status: user.seller.status,
            storeName: user.seller.store?.name ?? null,
            storeSlug: user.seller.store?.slug ?? null,
          }
        : null,
    };
  }

  async updateUserStatus(
    adminUserId: string,
    targetUserId: string,
    dto: UpdateUserStatusDto,
  ): Promise<AdminUserItemDto> {
    if (targetUserId === adminUserId && dto.status === UserStatus.BANNED) {
      throw new AppException(
        ErrorCode.CANNOT_BAN_SELF,
        'Không thể tự khóa tài khoản quản trị của chính mình',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });
    if (!existing) {
      throw userNotFound();
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetUserId },
        data: { status: dto.status },
        select: ADMIN_USER_SELECT,
      });

      if (dto.status === UserStatus.BANNED) {
        await this.tokens.revokeAllForUser(targetUserId, tx);
      }

      return user;
    });

    // Sau khi commit: chặn luôn access token còn hạn của user bị khóa (JwtAuthGuard),
    // và bỏ chặn ngay khi mở khóa.
    if (dto.status === UserStatus.BANNED) {
      await this.bannedUsers.markBanned(targetUserId);
    } else {
      await this.bannedUsers.clear(targetUserId);
    }

    return toAdminUserItem(updated);
  }

  async listSellers(
    query: AdminSellersQueryDto,
  ): Promise<Paginated<AdminSellerSummaryDto>> {
    const { page, limit } = query;
    const where: Prisma.SellerWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { businessName: { contains: query.q, mode: 'insensitive' } },
              { store: { name: { contains: query.q, mode: 'insensitive' } } },
              { user: { email: { contains: query.q, mode: 'insensitive' } } },
              {
                user: { fullName: { contains: query.q, mode: 'insensitive' } },
              },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`sellers s JOIN users u ON u.id = s.user_id LEFT JOIN stores st ON st.seller_id = s.id`,
                    id: Prisma.sql`s.id`,
                    createdAt: Prisma.sql`s.created_at`,
                    columns: [
                      Prisma.sql`s.business_name`,
                      Prisma.sql`st.name`,
                      Prisma.sql`u.full_name`,
                    ],
                  }),
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.seller.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          userId: true,
          businessName: true,
          phone: true,
          taxCode: true,
          status: true,
          rejectionReason: true,
          approvedAt: true,
          createdAt: true,
          store: {
            select: { id: true, name: true, slug: true, logoUrl: true },
          },
          user: {
            select: { id: true, email: true, fullName: true, status: true },
          },
        },
      }),
      this.prisma.seller.count({ where }),
    ]);

    return Paginated.of(rows, page, limit, total);
  }

  async getSellerDetail(sellerId: string): Promise<AdminSellerDetailDto> {
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: {
        id: true,
        userId: true,
        businessName: true,
        phone: true,
        taxCode: true,
        status: true,
        rejectionReason: true,
        approvedAt: true,
        createdAt: true,
        updatedAt: true,
        store: {
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            logoUrl: true,
            createdAt: true,
            updatedAt: true,
            _count: {
              select: { products: { where: { deletedAt: null } } },
            },
          },
        },
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
    if (!seller) {
      throw new AppException(
        ErrorCode.SELLER_NOT_FOUND,
        'Không tìm thấy hồ sơ người bán',
        HttpStatus.NOT_FOUND,
      );
    }

    const { store, user, ...sellerData } = seller;
    return {
      seller: sellerData,
      store: store
        ? {
            id: store.id,
            name: store.name,
            slug: store.slug,
            description: store.description,
            logoUrl: store.logoUrl,
            productCount: store._count.products,
            createdAt: store.createdAt,
            updatedAt: store.updatedAt,
          }
        : null,
      user,
    };
  }
}

function toAdminUserItem(record: AdminUserRecord): AdminUserItemDto {
  return {
    id: record.id,
    email: record.email,
    fullName: record.fullName,
    phone: record.phone,
    avatarUrl: record.avatarUrl,
    status: record.status,
    roles: record.userRoles
      .map((ur) => ur.role.name as Role)
      .filter((r) => Object.values(Role).includes(r)),
    sellerStatus: record.seller?.status ?? null,
    createdAt: record.createdAt,
  };
}

function userNotFound(): AppException {
  return new AppException(
    ErrorCode.USER_NOT_FOUND,
    'Không tìm thấy người dùng',
    HttpStatus.NOT_FOUND,
  );
}
