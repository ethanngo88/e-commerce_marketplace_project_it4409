import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { toCsv } from '../../common/utils/csv';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { resolveDateRange } from '../sellers/sellers.service';
import {
  AdminOrdersReportQueryDto,
  AdminRevenueQueryDto,
} from './dto/admin-query.dto';

const DEFAULT_REPORT_DAYS = 30;
/** Khoảng ngày tối đa của một lần xuất báo cáo. */
export const MAX_REPORT_RANGE_DAYS = 366;
/** Số dòng tối đa của báo cáo đơn hàng; vượt thì yêu cầu thu hẹp khoảng ngày. */
export const MAX_REPORT_ROWS = 50_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CsvReport {
  filename: string;
  content: Buffer;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isoTimestamp(date: Date | null): string | null {
  return date ? date.toISOString().replace('T', ' ').slice(0, 19) : null;
}

@Injectable()
export class AdminReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Mỗi dòng là một kiện hàng (seller order) đặt trong khoảng ngày, theo giờ UTC. */
  async ordersCsv(query: AdminOrdersReportQueryDto): Promise<CsvReport> {
    const { fromDate, toDate } = resolveDateRange(
      query.from,
      query.to,
      DEFAULT_REPORT_DAYS,
      MAX_REPORT_RANGE_DAYS,
    );
    const where: Prisma.SellerOrderWhereInput = {
      createdAt: { gte: fromDate, lte: toDate },
      ...(query.status ? { status: query.status } : {}),
    };

    const total = await this.prisma.sellerOrder.count({ where });
    if (total > MAX_REPORT_ROWS) {
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        `Báo cáo có ${total} dòng, vượt giới hạn ${MAX_REPORT_ROWS}. Hãy thu hẹp khoảng ngày.`,
        HttpStatus.BAD_REQUEST,
        [{ field: 'from', message: 'Khoảng ngày quá rộng' }],
      );
    }

    const rows = await this.prisma.sellerOrder.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
      select: {
        code: true,
        status: true,
        subtotal: true,
        shippingFee: true,
        shopDiscount: true,
        platformDiscount: true,
        total: true,
        createdAt: true,
        completedAt: true,
        cancelledAt: true,
        store: { select: { name: true } },
        order: {
          select: {
            code: true,
            paymentMethod: true,
            customer: { select: { fullName: true, email: true } },
          },
        },
      },
    });

    const content = toCsv(
      [
        'Mã kiện hàng',
        'Mã đơn hàng',
        'Thời điểm đặt (UTC)',
        'Cửa hàng',
        'Khách hàng',
        'Email khách hàng',
        'Trạng thái',
        'Thanh toán',
        'Tạm tính',
        'Phí vận chuyển',
        'Giảm giá shop',
        'Giảm giá sàn',
        'Khách trả',
        'Giá trị (gồm giảm giá sàn)',
        'Thời điểm hoàn tất (UTC)',
        'Thời điểm hủy (UTC)',
      ],
      rows.map((row) => [
        row.code,
        row.order.code,
        isoTimestamp(row.createdAt),
        row.store.name,
        row.order.customer.fullName,
        row.order.customer.email,
        row.status,
        row.order.paymentMethod,
        row.subtotal,
        row.shippingFee,
        row.shopDiscount,
        row.platformDiscount,
        row.total,
        row.total + row.platformDiscount,
        isoTimestamp(row.completedAt),
        isoTimestamp(row.cancelledAt),
      ]),
    );

    return {
      filename: `don-hang_${isoDay(fromDate)}_${isoDay(toDate)}.csv`,
      content,
    };
  }

  /**
   * Doanh thu theo ngày UTC, cùng cách tính với biểu đồ ở trang tổng quan:
   * kiện hàng COMPLETED, doanh thu = total + platform_discount. Ngày không có
   * đơn vẫn có dòng (bằng 0); dòng cuối là tổng.
   */
  async revenueCsv(query: AdminRevenueQueryDto): Promise<CsvReport> {
    const { fromDate, toDate } = resolveDateRange(
      query.from,
      query.to,
      DEFAULT_REPORT_DAYS,
      MAX_REPORT_RANGE_DAYS,
    );

    const rows = await this.prisma.$queryRaw<
      Array<{
        date: string;
        order_count: bigint | number;
        revenue: bigint | number;
        platform_discount: bigint | number;
        shop_discount: bigint | number;
      }>
    >(Prisma.sql`
      SELECT
        to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
        COUNT(*)::bigint AS order_count,
        COALESCE(SUM(total + platform_discount), 0)::bigint AS revenue,
        COALESCE(SUM(platform_discount), 0)::bigint AS platform_discount,
        COALESCE(SUM(shop_discount), 0)::bigint AS shop_discount
      FROM seller_orders
      WHERE status = 'COMPLETED'::"seller_order_status"
        AND completed_at >= ${fromDate}
        AND completed_at <= ${toDate}
      GROUP BY 1
    `);
    const byDay = new Map(rows.map((row) => [row.date, row]));

    const body: Array<Array<string | number>> = [];
    const sum = { orders: 0, revenue: 0, platform: 0, shop: 0 };
    const firstDay = Date.UTC(
      fromDate.getUTCFullYear(),
      fromDate.getUTCMonth(),
      fromDate.getUTCDate(),
    );
    for (let day = firstDay; day <= toDate.getTime(); day += DAY_MS) {
      const key = isoDay(new Date(day));
      const row = byDay.get(key);
      const orders = Number(row?.order_count ?? 0);
      const revenue = Number(row?.revenue ?? 0);
      const platform = Number(row?.platform_discount ?? 0);
      const shop = Number(row?.shop_discount ?? 0);
      sum.orders += orders;
      sum.revenue += revenue;
      sum.platform += platform;
      sum.shop += shop;
      body.push([key, orders, revenue, platform, shop]);
    }
    body.push(['Tổng', sum.orders, sum.revenue, sum.platform, sum.shop]);

    return {
      filename: `doanh-thu_${isoDay(fromDate)}_${isoDay(toDate)}.csv`,
      content: toCsv(
        [
          'Ngày (UTC)',
          'Số kiện hoàn tất',
          'Doanh thu (VND)',
          'Giảm giá sàn (VND)',
          'Giảm giá shop (VND)',
        ],
        body,
      ),
    };
  }
}
