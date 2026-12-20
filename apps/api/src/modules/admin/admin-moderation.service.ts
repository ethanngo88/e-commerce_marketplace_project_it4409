import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { findIdsIgnoringAccents } from '../../common/utils/text-search';
import { Prisma, ProductStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { recalculateProductRating } from '../reviews/reviews.service';
import {
  UpdateAdminProductStatusDto,
  UpdateReviewVisibilityDto,
} from './dto/admin-action.dto';
import {
  AdminProductsQueryDto,
  AdminReviewsQueryDto,
} from './dto/admin-query.dto';
import {
  AdminProductItemDto,
  AdminReviewItemDto,
} from './dto/admin-response.dto';

/** Kiểm duyệt sản phẩm và đánh giá (doc 05 mục 14.3). */
@Injectable()
export class AdminModerationService {
  constructor(private readonly prisma: PrismaService) {}

  async listProducts(
    query: AdminProductsQueryDto,
  ): Promise<Paginated<AdminProductItemDto>> {
    const { page, limit } = query;
    const where: Prisma.ProductWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.storeId ? { storeId: query.storeId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { store: { name: { contains: query.q, mode: 'insensitive' } } },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`products p JOIN stores st ON st.id = p.store_id`,
                    id: Prisma.sql`p.id`,
                    createdAt: Prisma.sql`p.created_at`,
                    columns: [Prisma.sql`p.name`, Prisma.sql`st.name`],
                  }),
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          minPrice: true,
          ratingAvg: true,
          ratingCount: true,
          soldCount: true,
          createdAt: true,
          store: { select: { id: true, name: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          images: {
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            take: 1,
            select: { url: true },
          },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    const items: AdminProductItemDto[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status,
      minPrice: row.minPrice,
      ratingAvg: Number(row.ratingAvg),
      ratingCount: row.ratingCount,
      soldCount: row.soldCount,
      thumbnail: row.images[0]?.url ?? null,
      store: row.store,
      category: row.category,
      createdAt: row.createdAt,
    }));

    return Paginated.of(items, page, limit, total);
  }

  async updateProductStatus(
    productId: string,
    dto: UpdateAdminProductStatusDto,
  ): Promise<{ id: string; status: ProductStatus }> {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true, publishedAt: true },
    });
    if (!existing) {
      throw new AppException(
        ErrorCode.PRODUCT_NOT_FOUND,
        'Không tìm thấy sản phẩm',
        HttpStatus.NOT_FOUND,
      );
    }

    const status = dto.status as ProductStatus;
    // Admin gỡ cấm về ACTIVE: ghi mốc đăng bán nếu chưa có, nhưng không báo người
    // theo dõi (thông báo "sản phẩm mới" chỉ gửi khi Seller tự đăng bán).
    const markPublished =
      status === ProductStatus.ACTIVE && existing.publishedAt === null;
    return this.prisma.product.update({
      where: { id: productId },
      data: { status, ...(markPublished ? { publishedAt: new Date() } : {}) },
      select: { id: true, status: true },
    });
  }

  async listReviews(
    query: AdminReviewsQueryDto,
  ): Promise<Paginated<AdminReviewItemDto>> {
    const { page, limit } = query;
    const where: Prisma.ReviewWhereInput = {
      ...(query.productId ? { productId: query.productId } : {}),
      ...(query.isHidden !== undefined ? { isHidden: query.isHidden } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          rating: true,
          comment: true,
          isHidden: true,
          createdAt: true,
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, email: true, fullName: true } },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    return Paginated.of(rows, page, limit, total);
  }

  /**
   * Ẩn hoặc hiện review (doc 05 mục 14.3) và tính lại ratingAvg, ratingCount
   * của sản phẩm từ các review đang hiển thị trong cùng transaction.
   */
  async updateReviewVisibility(
    reviewId: string,
    dto: UpdateReviewVisibilityDto,
  ): Promise<AdminReviewItemDto> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({
        where: { id: reviewId },
        select: { id: true, productId: true },
      });
      if (!existing) {
        throw new AppException(
          ErrorCode.REVIEW_NOT_FOUND,
          'Không tìm thấy đánh giá',
          HttpStatus.NOT_FOUND,
        );
      }

      const updated = await tx.review.update({
        where: { id: reviewId },
        data: { isHidden: dto.isHidden },
        select: {
          id: true,
          rating: true,
          comment: true,
          isHidden: true,
          createdAt: true,
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, email: true, fullName: true } },
        },
      });

      await recalculateProductRating(tx, existing.productId);

      return updated;
    });
  }
}
