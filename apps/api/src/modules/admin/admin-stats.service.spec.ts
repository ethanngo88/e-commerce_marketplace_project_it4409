import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  AdminStatsService,
  ADMIN_STATS_OVERVIEW_CACHE_KEY,
  ADMIN_STATS_OVERVIEW_TTL_SECONDS,
} from './admin-stats.service';

describe('AdminStatsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let redis: jest.Mocked<Pick<RedisService, 'getJson' | 'setJson'>>;
  let service: AdminStatsService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation((async (fn: unknown) => {
      if (typeof fn === 'function') {
        return (fn as (tx: PrismaService) => Promise<unknown>)(prisma);
      }
      return [];
    }) as never);
    redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    service = new AdminStatsService(prisma, redis as unknown as RedisService);
  });

  describe('stats and Redis cache', () => {
    it('should return cached overview stats on Redis hit without querying DB', async () => {
      const cached = {
        userCount: 10,
        sellerCount: 2,
        pendingSellerCount: 1,
        productCount: 36,
        orderCount: 5,
        revenue: 1500000,
      };
      redis.getJson.mockResolvedValueOnce(cached);

      const result = await service.getOverviewStats();
      expect(result).toEqual(cached);
      expect(prisma.user.count).not.toHaveBeenCalled();
    });

    it('should query DB and populate Redis cache on cache miss', async () => {
      prisma.user.count.mockResolvedValue(12);
      prisma.seller.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
      prisma.product.count.mockResolvedValue(40);
      prisma.order.count.mockResolvedValue(7);
      prisma.sellerOrder.aggregate.mockResolvedValue({
        _sum: { total: 2500000 },
      } as never);

      const result = await service.getOverviewStats();

      expect(result).toEqual({
        userCount: 12,
        sellerCount: 3,
        pendingSellerCount: 2,
        productCount: 40,
        orderCount: 7,
        revenue: 2500000,
      });
      expect(redis.setJson).toHaveBeenCalledWith(
        ADMIN_STATS_OVERVIEW_CACHE_KEY,
        result,
        ADMIN_STATS_OVERVIEW_TTL_SECONDS,
      );
    });

    it('should map daily revenue and top stores from raw SQL', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        { date: '2026-11-28', revenue: BigInt(500000), order_count: BigInt(2) },
      ]);
      const revenue = await service.getDailyRevenue({
        from: '2026-11-01',
        to: '2026-11-30',
      });
      expect(revenue).toEqual([
        { date: '2026-11-28', revenue: 500000, orderCount: 2 },
      ]);

      prisma.$queryRaw.mockResolvedValueOnce([
        {
          store_id: 'store-1',
          name: 'Shop An',
          revenue: BigInt(900000),
          order_count: BigInt(4),
        },
      ]);
      const topStores = await service.getTopStores({ limit: 5 });
      expect(topStores).toEqual([
        { storeId: 'store-1', name: 'Shop An', revenue: 900000, orderCount: 4 },
      ]);
    });
  });
});
