import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { SellerStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ProductSummaryDto } from '../products/dto/product-response.dto';
import { QueryProductsDto } from '../products/dto/query-products.dto';
import { ProductsService } from '../products/products.service';
import {
  FollowedStoreDto,
  FollowStatusDto,
  StoreFollowerDto,
} from './dto/follow.dto';

/** Số người theo dõi đọc ra mỗi lượt khi gửi thông báo hàng loạt. */
export const FOLLOWER_BATCH_SIZE = 500;

function storeNotFound(): AppException {
  return new AppException(
    ErrorCode.STORE_NOT_FOUND,
    'Không tìm thấy cửa hàng',
    HttpStatus.NOT_FOUND,
  );
}

/**
 * Theo dõi cửa hàng (doc 03 mục 6.14). Module chỉ ghi bảng `store_follows`;
 * đọc `stores`, `sellers`, `users` để kiểm tra và hiển thị.
 */
@Injectable()
export class FollowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async getStatus(userId: string, slug: string): Promise<FollowStatusDto> {
    const store = await this.findApprovedStore(slug);
    const following = await this.prisma.storeFollow.findUnique({
      where: { userId_storeId: { userId, storeId: store.id } },
      select: { userId: true },
    });
    return this.status(
      store.id,
      following !== null,
      store.sellerUserId === userId,
    );
  }

  /** Theo dõi một cửa hàng. Gọi lại khi đã theo dõi vẫn trả 200, không tạo bản ghi trùng. */
  async follow(userId: string, slug: string): Promise<FollowStatusDto> {
    const store = await this.findApprovedStore(slug);
    if (store.sellerUserId === userId) {
      throw new AppException(
        ErrorCode.CANNOT_FOLLOW_OWN_STORE,
        'Không thể theo dõi cửa hàng của chính bạn',
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.prisma.storeFollow.createMany({
      data: [{ userId, storeId: store.id }],
      skipDuplicates: true,
    });
    return this.status(store.id, true, false);
  }

  /**
   * Bỏ theo dõi. Không yêu cầu Seller còn APPROVED để khách luôn bỏ được một shop
   * đã ngừng hoạt động. Gọi lại khi chưa theo dõi vẫn trả 200.
   */
  async unfollow(userId: string, slug: string): Promise<FollowStatusDto> {
    const store = await this.prisma.store.findUnique({
      where: { slug },
      select: { id: true, seller: { select: { userId: true } } },
    });
    if (!store) {
      throw storeNotFound();
    }

    await this.prisma.storeFollow.deleteMany({
      where: { userId, storeId: store.id },
    });
    return this.status(store.id, false, store.seller.userId === userId);
  }

  /** Các shop khách đang theo dõi, mới theo dõi trước. Chỉ gồm shop còn hoạt động. */
  async listFollowedStores(
    userId: string,
    query: PageQueryDto,
  ): Promise<Paginated<FollowedStoreDto>> {
    const { page, limit } = query;
    const where = {
      userId,
      store: { seller: { status: SellerStatus.APPROVED } },
    };

    const [rows, total] = await Promise.all([
      this.prisma.storeFollow.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { storeId: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          createdAt: true,
          store: {
            select: {
              id: true,
              name: true,
              slug: true,
              description: true,
              logoUrl: true,
              _count: {
                select: {
                  followers: true,
                  products: { where: { status: 'ACTIVE', deletedAt: null } },
                },
              },
            },
          },
        },
      }),
      this.prisma.storeFollow.count({ where }),
    ]);

    const items = rows.map(({ createdAt, store }) => ({
      id: store.id,
      name: store.name,
      slug: store.slug,
      description: store.description,
      logoUrl: store.logoUrl,
      productCount: store._count.products,
      followerCount: store._count.followers,
      followedAt: createdAt,
    }));
    return Paginated.of(items, page, limit, total);
  }

  /** Người theo dõi cửa hàng (cho Seller Center). Chỉ trả tên và ảnh đại diện. */
  async listFollowers(
    storeId: string,
    query: PageQueryDto,
  ): Promise<Paginated<StoreFollowerDto>> {
    const { page, limit } = query;
    const [rows, total] = await Promise.all([
      this.prisma.storeFollow.findMany({
        where: { storeId },
        orderBy: [{ createdAt: 'desc' }, { userId: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          createdAt: true,
          user: { select: { id: true, fullName: true, avatarUrl: true } },
        },
      }),
      this.prisma.storeFollow.count({ where: { storeId } }),
    ]);

    const items = rows.map(({ createdAt, user }) => ({
      userId: user.id,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      followedAt: createdAt,
    }));
    return Paginated.of(items, page, limit, total);
  }

  /** Sản phẩm công khai của các shop khách đang theo dõi, cùng bộ lọc với `GET /products`. */
  searchFollowedProducts(
    userId: string,
    query: QueryProductsDto,
  ): Promise<Paginated<ProductSummaryDto>> {
    return this.products.searchPublic(query, { followerId: userId });
  }

  /**
   * Duyệt id người theo dõi theo từng lô, không nạp cả danh sách vào bộ nhớ.
   * Dùng khi gửi thông báo cho mọi người theo dõi một shop.
   */
  async *followerIdBatches(
    storeId: string,
    batchSize: number = FOLLOWER_BATCH_SIZE,
  ): AsyncGenerator<string[]> {
    let lastUserId: string | undefined;
    for (;;) {
      const rows = await this.prisma.storeFollow.findMany({
        where: {
          storeId,
          ...(lastUserId ? { userId: { gt: lastUserId } } : {}),
        },
        orderBy: { userId: 'asc' },
        take: batchSize,
        select: { userId: true },
      });
      if (rows.length === 0) {
        return;
      }
      yield rows.map((row) => row.userId);
      if (rows.length < batchSize) {
        return;
      }
      lastUserId = rows[rows.length - 1].userId;
    }
  }

  private async findApprovedStore(
    slug: string,
  ): Promise<{ id: string; sellerUserId: string }> {
    const store = await this.prisma.store.findFirst({
      where: { slug, seller: { status: SellerStatus.APPROVED } },
      select: { id: true, seller: { select: { userId: true } } },
    });
    if (!store) {
      throw storeNotFound();
    }
    return { id: store.id, sellerUserId: store.seller.userId };
  }

  private async status(
    storeId: string,
    following: boolean,
    isOwnStore: boolean,
  ): Promise<FollowStatusDto> {
    const followerCount = await this.prisma.storeFollow.count({
      where: { storeId },
    });
    return { storeId, following, followerCount, isOwnStore };
  }
}
