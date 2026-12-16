import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { ErrorCode } from '../../common/errors/error-codes';
import { DomainEvent } from '../../common/events/domain-events';
import { SellerOrderStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { QueryMyReviewsDto, QueryProductReviewsDto } from './dto/review.dto';
import {
  maskFullName,
  REVIEW_EDIT_WINDOW_MS,
  ReviewsService,
} from './reviews.service';

describe('ReviewsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let events: DeepMockProxy<EventEmitter2>;
  let service: ReviewsService;

  const userId = 'user-1';
  const productId = 'prod-1';
  const orderItemId = 'oi-1';
  const reviewId = 'rev-1';

  const makeReviewRow = (overrides: Record<string, unknown> = {}) => ({
    id: reviewId,
    rating: 5,
    comment: 'Sản phẩm tốt',
    createdAt: new Date('2026-12-08T08:00:00.000Z'),
    updatedAt: new Date('2026-12-08T08:00:00.000Z'),
    user: { fullName: 'Nguyễn Văn An', avatarUrl: null },
    orderItem: { variantName: 'Đỏ / L' },
    ...overrides,
  });

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    events = mockDeep<EventEmitter2>();
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    service = new ReviewsService(prisma, events);
  });

  describe('maskFullName', () => {
    it('should mask reviewer full name parts while keeping initials', () => {
      expect(maskFullName('Nguyễn Văn An')).toBe('N****n V*n A*');
      expect(maskFullName('Trần Thị C')).toBe('T**n T*ị C');
    });
  });

  describe('listForProduct', () => {
    it('should return masked reviews and summary ignoring hidden reviews', async () => {
      prisma.product.findFirst.mockResolvedValue({ id: productId } as never);
      prisma.review.findMany.mockResolvedValue([makeReviewRow()] as never);
      prisma.review.count.mockResolvedValue(1);
      prisma.review.groupBy.mockResolvedValue([
        { rating: 5, _count: { _all: 2 } },
        { rating: 4, _count: { _all: 1 } },
      ] as never);

      const query = Object.assign(new QueryProductReviewsDto(), {
        page: 1,
        limit: 20,
      });
      const res = await service.listForProduct(productId, query);

      expect(res.data[0].user.fullName).toBe('N****n V*n A*');
      expect(res.meta.summary).toEqual({
        ratingAvg: 4.67,
        ratingCount: 3,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 },
      });
    });

    it('should throw 404 PRODUCT_NOT_FOUND for invisible or missing product', async () => {
      prisma.product.findFirst.mockResolvedValue(null);

      await expect(
        service.listForProduct(productId, new QueryProductReviewsDto()),
      ).rejects.toMatchObject({
        code: ErrorCode.PRODUCT_NOT_FOUND,
        status: 404,
      });
    });
  });

  describe('create', () => {
    it('should reject reviewing an order item that is not DELIVERED or COMPLETED', async () => {
      prisma.orderItem.findFirst.mockResolvedValue({
        id: orderItemId,
        productId,
        sellerOrder: { status: SellerOrderStatus.SHIPPING },
        review: null,
      } as never);

      await expect(
        service.create(userId, { orderItemId, rating: 5 }),
      ).rejects.toMatchObject({
        code: ErrorCode.REVIEW_NOT_ALLOWED,
        status: 403,
      });
    });

    it('should reject reviewing an order item owned by another user with 404 ORDER_ITEM_NOT_FOUND', async () => {
      prisma.orderItem.findFirst.mockResolvedValue(null);

      await expect(
        service.create('other-user', { orderItemId, rating: 5 }),
      ).rejects.toMatchObject({
        code: ErrorCode.ORDER_ITEM_NOT_FOUND,
        status: 404,
      });
    });

    it('should reject duplicate review with 409 REVIEW_ALREADY_EXISTS', async () => {
      prisma.orderItem.findFirst.mockResolvedValue({
        id: orderItemId,
        productId,
        sellerOrder: { status: SellerOrderStatus.DELIVERED },
        review: { id: 'existing-rev' },
      } as never);

      await expect(
        service.create(userId, { orderItemId, rating: 5 }),
      ).rejects.toMatchObject({
        code: ErrorCode.REVIEW_ALREADY_EXISTS,
        status: 409,
      });
    });

    it('should create review, recalculate product rating in transaction, and emit REVIEW_CREATED', async () => {
      prisma.orderItem.findFirst.mockResolvedValue({
        id: orderItemId,
        productId,
        sellerOrder: { status: SellerOrderStatus.COMPLETED },
        review: null,
      } as never);
      prisma.review.create.mockResolvedValue(makeReviewRow() as never);
      prisma.review.aggregate.mockResolvedValue({
        _count: { _all: 3 },
        _avg: { rating: 4.6666 },
      } as never);
      prisma.product.update.mockResolvedValue({ id: productId } as never);

      const res = await service.create(userId, {
        orderItemId,
        rating: 5,
        comment: 'Sản phẩm tốt',
      });

      expect(res.id).toBe(reviewId);
      expect(prisma.product.update).toHaveBeenCalledWith({
        where: { id: productId },
        data: { ratingCount: 3, ratingAvg: 4.67 },
      });
      expect(events.emit).toHaveBeenCalledWith(DomainEvent.REVIEW_CREATED, {
        reviewId,
        productId,
      });
    });
  });

  describe('update', () => {
    it('should reject editing after 7 days with 403 REVIEW_EDIT_EXPIRED', async () => {
      prisma.review.findFirst.mockResolvedValue({
        id: reviewId,
        productId,
        createdAt: new Date(Date.now() - REVIEW_EDIT_WINDOW_MS - 1000),
      } as never);

      await expect(
        service.update(userId, reviewId, { rating: 4 }),
      ).rejects.toMatchObject({
        code: ErrorCode.REVIEW_EDIT_EXPIRED,
        status: 403,
      });
    });

    it('should throw 404 REVIEW_NOT_FOUND for foreign review', async () => {
      prisma.review.findFirst.mockResolvedValue(null);

      await expect(
        service.update('other-user', reviewId, { rating: 4 }),
      ).rejects.toMatchObject({
        code: ErrorCode.REVIEW_NOT_FOUND,
        status: 404,
      });
    });

    it('should update review within 7 days, recalculate rating, and emit REVIEW_UPDATED', async () => {
      prisma.review.findFirst.mockResolvedValue({
        id: reviewId,
        productId,
        createdAt: new Date(Date.now() - 1000),
      } as never);
      prisma.review.update.mockResolvedValue(
        makeReviewRow({ rating: 4, comment: 'Ổn' }) as never,
      );
      prisma.review.aggregate.mockResolvedValue({
        _count: { _all: 2 },
        _avg: { rating: 4.5 },
      } as never);
      prisma.product.update.mockResolvedValue({ id: productId } as never);

      const res = await service.update(userId, reviewId, {
        rating: 4,
        comment: 'Ổn',
      });

      expect(res.rating).toBe(4);
      expect(prisma.product.update).toHaveBeenCalledWith({
        where: { id: productId },
        data: { ratingCount: 2, ratingAvg: 4.5 },
      });
      expect(events.emit).toHaveBeenCalledWith(DomainEvent.REVIEW_UPDATED, {
        reviewId,
        productId,
      });
    });
  });

  describe('listMyReviews', () => {
    it('should return paginated reviews written by current user', async () => {
      prisma.review.findMany.mockResolvedValue([
        {
          id: reviewId,
          orderItemId,
          rating: 5,
          comment: 'Tốt',
          isHidden: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          orderItem: { variantName: 'Đỏ / L' },
          product: {
            id: productId,
            name: 'Áo thun',
            slug: 'ao-thun',
            images: [{ url: 'https://cdn.example.com/1.jpg' }],
          },
        },
      ] as never);
      prisma.review.count.mockResolvedValue(1);

      const res = await service.listMyReviews(
        userId,
        Object.assign(new QueryMyReviewsDto(), { page: 1, limit: 20 }),
      );

      expect(res.data[0].product.thumbnailUrl).toBe(
        'https://cdn.example.com/1.jpg',
      );
      expect(res.meta.total).toBe(1);
    });
  });
});
