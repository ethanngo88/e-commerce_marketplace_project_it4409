import { HttpStatus, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { DomainEvent } from '../../common/events/domain-events';
import { Paginated } from '../../common/pagination/paginated';
import {
  Prisma,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateReviewDto,
  MyReviewDto,
  QueryMyReviewsDto,
  QueryProductReviewsDto,
  ReviewDto,
  ReviewSummaryDto,
  UpdateReviewDto,
} from './dto/review.dto';

export const REVIEW_EDIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const REVIEW_SELECT = {
  id: true,
  rating: true,
  comment: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { fullName: true, avatarUrl: true } },
  orderItem: { select: { variantName: true } },
} satisfies Prisma.ReviewSelect;

type ReviewRecord = Prisma.ReviewGetPayload<{
  select: typeof REVIEW_SELECT;
}>;

/**
 * Che bớt tên người đánh giá khi hiển thị công khai (doc 05 mục 12).
 * Ví dụ: "Nguyễn Văn An" -> "N****n V*n A*".
 */
export function maskFullName(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => {
      const chars = [...word];
      if (chars.length <= 1) {
        return word;
      }
      if (chars.length === 2) {
        return `${chars[0]}*`;
      }
      return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
    })
    .join(' ');
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  async listForProduct(
    productId: string,
    query: QueryProductReviewsDto,
  ): Promise<Paginated<ReviewDto>> {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        status: ProductStatus.ACTIVE,
        deletedAt: null,
        store: {
          seller: { status: SellerStatus.APPROVED },
        },
      },
      select: { id: true },
    });

    if (!product) {
      throw new AppException(
        ErrorCode.PRODUCT_NOT_FOUND,
        'Không tìm thấy sản phẩm',
        HttpStatus.NOT_FOUND,
      );
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ReviewWhereInput = {
      productId,
      isHidden: false,
      ...(query.rating !== undefined ? { rating: query.rating } : {}),
    };

    const [rows, total, groupedRatings] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: REVIEW_SELECT,
      }),
      this.prisma.review.count({ where }),
      this.prisma.review.groupBy({
        by: ['rating'],
        where: { productId, isHidden: false },
        _count: { _all: true },
      }),
    ]);

    const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    let ratingCount = 0;
    let ratingSum = 0;
    for (const row of groupedRatings) {
      const count = row._count._all;
      if (row.rating >= 1 && row.rating <= 5) {
        distribution[row.rating as 1 | 2 | 3 | 4 | 5] = count;
        ratingCount += count;
        ratingSum += row.rating * count;
      }
    }

    const summary: ReviewSummaryDto = {
      ratingAvg:
        ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 100) / 100 : 0,
      ratingCount,
      distribution,
    };

    const items = rows.map((row) => toReviewDto(row, true));
    return Paginated.of(items, page, limit, total, { summary });
  }

  async create(userId: string, dto: CreateReviewDto): Promise<ReviewDto> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      const orderItem = await tx.orderItem.findFirst({
        where: {
          id: dto.orderItemId,
          sellerOrder: {
            order: { customerId: userId },
          },
        },
        select: {
          id: true,
          productId: true,
          sellerOrder: { select: { status: true } },
          review: { select: { id: true } },
        },
      });

      if (!orderItem) {
        throw new AppException(
          ErrorCode.ORDER_ITEM_NOT_FOUND,
          'Không tìm thấy sản phẩm trong đơn hàng của bạn',
          HttpStatus.NOT_FOUND,
        );
      }

      if (
        orderItem.sellerOrder.status !== SellerOrderStatus.DELIVERED &&
        orderItem.sellerOrder.status !== SellerOrderStatus.COMPLETED
      ) {
        throw new AppException(
          ErrorCode.REVIEW_NOT_ALLOWED,
          'Chỉ có thể đánh giá sau khi đơn hàng đã được giao',
          HttpStatus.FORBIDDEN,
        );
      }

      if (orderItem.review) {
        throw new AppException(
          ErrorCode.REVIEW_ALREADY_EXISTS,
          'Bạn đã đánh giá sản phẩm này rồi',
          HttpStatus.CONFLICT,
        );
      }

      const created = await tx.review.create({
        data: {
          orderItemId: orderItem.id,
          productId: orderItem.productId,
          userId,
          rating: dto.rating,
          comment: dto.comment ?? null,
        },
        select: REVIEW_SELECT,
      });

      await recalculateProductRating(tx, orderItem.productId);

      return {
        review: toReviewDto(created, false),
        productId: orderItem.productId,
      };
    });

    this.events.emit(DomainEvent.REVIEW_CREATED, {
      reviewId: txResult.review.id,
      productId: txResult.productId,
    });

    return txResult.review;
  }

  async update(
    userId: string,
    reviewId: string,
    dto: UpdateReviewDto,
  ): Promise<ReviewDto> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findFirst({
        where: { id: reviewId, userId },
        select: {
          id: true,
          productId: true,
          createdAt: true,
        },
      });

      if (!existing) {
        throw new AppException(
          ErrorCode.REVIEW_NOT_FOUND,
          'Không tìm thấy đánh giá',
          HttpStatus.NOT_FOUND,
        );
      }

      if (Date.now() - existing.createdAt.getTime() > REVIEW_EDIT_WINDOW_MS) {
        throw new AppException(
          ErrorCode.REVIEW_EDIT_EXPIRED,
          'Đã quá thời hạn 7 ngày để chỉnh sửa đánh giá',
          HttpStatus.FORBIDDEN,
        );
      }

      const updated = await tx.review.update({
        where: { id: existing.id },
        data: {
          ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
          ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
        },
        select: REVIEW_SELECT,
      });

      await recalculateProductRating(tx, existing.productId);

      return {
        review: toReviewDto(updated, false),
        productId: existing.productId,
      };
    });

    this.events.emit(DomainEvent.REVIEW_UPDATED, {
      reviewId: txResult.review.id,
      productId: txResult.productId,
    });

    return txResult.review;
  }

  async listMyReviews(
    userId: string,
    query: QueryMyReviewsDto,
  ): Promise<Paginated<MyReviewDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ReviewWhereInput = { userId };

    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          orderItemId: true,
          rating: true,
          comment: true,
          isHidden: true,
          createdAt: true,
          updatedAt: true,
          orderItem: { select: { variantName: true } },
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              images: {
                orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
                take: 1,
                select: { url: true },
              },
            },
          },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    const items: MyReviewDto[] = rows.map((row) => ({
      id: row.id,
      orderItemId: row.orderItemId,
      product: {
        id: row.product.id,
        name: row.product.name,
        slug: row.product.slug,
        thumbnailUrl: row.product.images[0]?.url ?? null,
      },
      variantName: row.orderItem.variantName,
      rating: row.rating,
      comment: row.comment,
      isHidden: row.isHidden,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));

    return Paginated.of(items, page, limit, total);
  }
}

/**
 * Tính lại ratingAvg, ratingCount của sản phẩm từ các review không bị ẩn (doc 04 mục 6.3).
 * Dùng chung cho tạo, sửa review và Admin ẩn/hiện review.
 *
 * Khóa dòng sản phẩm trước khi tính: hai review của cùng sản phẩm ghi đồng thời thì
 * transaction sau đợi transaction trước commit rồi mới đếm, nên thấy đủ cả hai review.
 * Không khóa thì mỗi bên chỉ thấy review của mình và ghi đè số của bên kia.
 */
export async function recalculateProductRating(
  tx: Prisma.TransactionClient,
  productId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;

  const agg = await tx.review.aggregate({
    where: { productId, isHidden: false },
    _count: { _all: true },
    _avg: { rating: true },
  });

  const ratingCount = agg._count._all;
  const ratingAvg =
    ratingCount > 0 && agg._avg.rating !== null
      ? Math.round(agg._avg.rating * 100) / 100
      : 0;

  await tx.product.update({
    where: { id: productId },
    data: { ratingCount, ratingAvg },
  });
}

function toReviewDto(row: ReviewRecord, maskName: boolean): ReviewDto {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    user: {
      fullName: maskName ? maskFullName(row.user.fullName) : row.user.fullName,
      avatarUrl: row.user.avatarUrl,
    },
    variantName: row.orderItem.variantName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
