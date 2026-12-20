import { Injectable } from '@nestjs/common';
import {
  DEFAULT_RANGE_DAYS,
  resolveDateRange,
} from '../../common/utils/date-range';
import { VN_TIME_ZONE } from '../../common/utils/vn-day';
import {
  Prisma,
  SellerOrderStatus,
  SellerStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  AdminRevenueQueryDto,
  AdminTopStoresQueryDto,
} from './dto/admin-query.dto';
import {
  AdminDailyRevenueDto,
  AdminStatsOverviewDto,
  AdminTopStoreDto,
} from './dto/admin-response.dto';

/** Khóa cache Redis cho thống kê tổng quan Admin (doc 03 mục 9: TTL 30 giây). */
export const ADMIN_STATS_OVERVIEW_CACHE_KEY = 'admin:stats:overview';
export const ADMIN_STATS_OVERVIEW_TTL_SECONDS = 30;

const MAX_REVENUE_RANGE_DAYS = 90;

/** Thống kê toàn sàn (doc 05 mục 14.5). */
@Injectable()
export class AdminStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getOverviewStats(): Promise<AdminStatsOverviewDto> {
    const cached = await this.redis.getJson<AdminStatsOverviewDto>(
      ADMIN_STATS_OVERVIEW_CACHE_KEY,
    );
    if (cached) {
      return cached;
    }

    const [
      userCount,
      sellerCount,
      pendingSellerCount,
      productCount,
      orderCount,
      revenueAgg,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.seller.count({ where: { status: SellerStatus.APPROVED } }),
      this.prisma.seller.count({ where: { status: SellerStatus.PENDING } }),
      this.prisma.product.count({ where: { deletedAt: null } }),
      this.prisma.order.count(),
      this.prisma.sellerOrder.aggregate({
        where: { status: SellerOrderStatus.COMPLETED },
        _sum: { total: true, platformDiscount: true },
      }),
    ]);

    const overview: AdminStatsOverviewDto = {
      userCount,
      sellerCount,
      pendingSellerCount,
      productCount,
      orderCount,
      // Doanh thu của các shop: tiền khách trả cộng phần mã của sàn tài trợ.
      revenue:
        (revenueAgg._sum.total ?? 0) + (revenueAgg._sum.platformDiscount ?? 0),
    };

    await this.redis.setJson(
      ADMIN_STATS_OVERVIEW_CACHE_KEY,
      overview,
      ADMIN_STATS_OVERVIEW_TTL_SECONDS,
    );

    return overview;
  }

  async getDailyRevenue(
    query: AdminRevenueQueryDto,
  ): Promise<AdminDailyRevenueDto[]> {
    const { fromDate, toDate } = resolveDateRange(
      query.from,
      query.to,
      DEFAULT_RANGE_DAYS,
      MAX_REVENUE_RANGE_DAYS,
    );

    const rows = await this.prisma.$queryRaw<
      Array<{
        date: string;
        revenue: bigint | number;
        order_count: bigint | number;
      }>
    >(Prisma.sql`
      SELECT
        to_char(completed_at AT TIME ZONE ${VN_TIME_ZONE}, 'YYYY-MM-DD') AS date,
        COALESCE(SUM(total + platform_discount), 0)::bigint AS revenue,
        COUNT(*)::bigint AS order_count
      FROM seller_orders
      WHERE status = 'COMPLETED'::"seller_order_status"
        AND completed_at >= ${fromDate}
        AND completed_at <= ${toDate}
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    return rows.map((row) => ({
      date: row.date,
      revenue: Number(row.revenue),
      orderCount: Number(row.order_count),
    }));
  }

  async getTopStores(
    query: AdminTopStoresQueryDto,
  ): Promise<AdminTopStoreDto[]> {
    const { fromDate, toDate } = resolveDateRange(
      query.from,
      query.to,
      DEFAULT_RANGE_DAYS,
    );
    const limit = query.limit ?? 5;

    const rows = await this.prisma.$queryRaw<
      Array<{
        store_id: string;
        name: string;
        revenue: bigint | number;
        order_count: bigint | number;
      }>
    >(Prisma.sql`
      SELECT
        s.id AS store_id,
        s.name AS name,
        COALESCE(SUM(so.total + so.platform_discount), 0)::bigint AS revenue,
        COUNT(*)::bigint AS order_count
      FROM seller_orders so
      INNER JOIN stores s ON s.id = so.store_id
      WHERE so.status = 'COMPLETED'::"seller_order_status"
        AND so.completed_at >= ${fromDate}
        AND so.completed_at <= ${toDate}
      GROUP BY s.id, s.name
      ORDER BY revenue DESC, order_count DESC, s.id ASC
      LIMIT ${limit}
    `);

    return rows.map((row) => ({
      storeId: row.store_id,
      name: row.name,
      revenue: Number(row.revenue),
      orderCount: Number(row.order_count),
    }));
  }
}
