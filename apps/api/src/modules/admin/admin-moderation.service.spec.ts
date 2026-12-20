import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { Prisma, ProductStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminProductTargetStatus } from './dto/admin-action.dto';
import {
  AdminProductsQueryDto,
  AdminReviewsQueryDto,
} from './dto/admin-query.dto';

describe('AdminModerationService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: AdminModerationService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation((async (fn: unknown) => {
      if (typeof fn === 'function') {
        return (fn as (tx: PrismaService) => Promise<unknown>)(prisma);
      }
      return [];
    }) as never);
    service = new AdminModerationService(prisma);
  });

  describe('products and reviews moderation', () => {
    it('should list products and update status to BANNED/HIDDEN', async () => {
      prisma.product.findMany.mockResolvedValue([
        {
          id: 'prod-1',
          name: 'Áo thun',
          slug: 'ao-thun',
          status: ProductStatus.ACTIVE,
          minPrice: 120000,
          ratingAvg: new Prisma.Decimal('4.50'),
          ratingCount: 10,
          soldCount: 25,
          createdAt: new Date(),
          store: { id: 'store-1', name: 'Store A', slug: 'store-a' },
          category: { id: 'cat-1', name: 'Áo', slug: 'ao' },
          images: [{ url: 'https://img/1.jpg' }],
        } as never,
      ]);
      prisma.product.count.mockResolvedValue(1);

      const res = await service.listProducts(
        Object.assign(new AdminProductsQueryDto(), {
          q: 'áo',
          status: ProductStatus.ACTIVE,
        }),
      );
      expect(res.data[0].ratingAvg).toBe(4.5);
      expect(res.data[0].thumbnail).toBe('https://img/1.jpg');

      prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' } as never);
      prisma.product.update.mockResolvedValue({
        id: 'prod-1',
        status: ProductStatus.BANNED,
      } as never);

      const banned = await service.updateProductStatus('prod-1', {
        status: AdminProductTargetStatus.BANNED,
        reason: 'Vi phạm',
      });
      expect(banned.status).toBe(ProductStatus.BANNED);
    });

    it('should hide review and recalculate product ratingAvg and ratingCount', async () => {
      prisma.review.findMany.mockResolvedValue([]);
      prisma.review.count.mockResolvedValue(0);
      await service.listReviews(
        Object.assign(new AdminReviewsQueryDto(), { isHidden: false }),
      );

      prisma.review.findUnique.mockResolvedValue({
        id: 'rev-1',
        productId: 'prod-1',
      } as never);
      prisma.review.update.mockResolvedValue({
        id: 'rev-1',
        rating: 1,
        comment: 'Spam',
        isHidden: true,
        createdAt: new Date(),
        product: { id: 'prod-1', name: 'Áo', slug: 'ao' },
        user: { id: 'u-1', email: 'u@e.com', fullName: 'U' },
      } as never);
      prisma.review.aggregate.mockResolvedValue({
        _count: { _all: 2 },
        _avg: { rating: 4.5 },
      } as never);
      prisma.product.update.mockResolvedValue({} as never);

      const updated = await service.updateReviewVisibility('rev-1', {
        isHidden: true,
      });
      expect(updated.isHidden).toBe(true);
      expect(prisma.product.update).toHaveBeenCalledWith({
        where: { id: 'prod-1' },
        data: { ratingCount: 2, ratingAvg: 4.5 },
      });
    });

    it('should throw 404 REVIEW_NOT_FOUND when review missing', async () => {
      prisma.review.findUnique.mockResolvedValue(null);
      await expect(
        service.updateReviewVisibility('missing', { isHidden: true }),
      ).rejects.toMatchObject({ code: 'REVIEW_NOT_FOUND', status: 404 });
    });
  });
});
