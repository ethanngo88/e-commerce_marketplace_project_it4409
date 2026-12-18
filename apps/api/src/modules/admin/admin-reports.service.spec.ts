import { HttpStatus } from '@nestjs/common';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminReportsService, MAX_REPORT_ROWS } from './admin-reports.service';

function parse(content: Buffer): string[] {
  const text = content.toString('utf8');
  expect(text.startsWith('\uFEFF')).toBe(true);
  return text.slice(1).trimEnd().split('\r\n');
}

describe('AdminReportsService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: AdminReportsService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    service = new AdminReportsService(prisma);
  });

  it('should write one row per seller order and neutralise formulas', async () => {
    prisma.sellerOrder.count.mockResolvedValue(1);
    prisma.sellerOrder.findMany.mockResolvedValue([
      {
        code: 'SO-1',
        status: 'COMPLETED',
        subtotal: 300000,
        shippingFee: 30000,
        shopDiscount: 10000,
        platformDiscount: 20000,
        total: 300000,
        createdAt: new Date('2026-12-01T08:30:00Z'),
        completedAt: new Date('2026-12-03T09:00:00Z'),
        cancelledAt: null,
        store: { name: 'Shop "An"' },
        order: {
          code: 'ORD-1',
          paymentMethod: 'COD',
          customer: { fullName: '=HYPERLINK("http://evil")', email: 'k@x.vn' },
        },
      },
    ] as never);

    const report = await service.ordersCsv({
      from: '2026-12-01',
      to: '2026-12-18',
    });

    expect(report.filename).toBe('don-hang_2026-12-01_2026-12-18.csv');
    const [header, row] = parse(report.content);
    expect(header.startsWith('"Mã kiện hàng","Mã đơn hàng"')).toBe(true);
    expect(row).toBe(
      [
        '"SO-1"',
        '"ORD-1"',
        '"2026-12-01 08:30:00"',
        '"Shop ""An"""',
        '"\'=HYPERLINK(""http://evil"")"',
        '"k@x.vn"',
        '"COMPLETED"',
        '"COD"',
        '300000',
        '30000',
        '10000',
        '20000',
        '300000',
        '320000',
        '"2026-12-03 09:00:00"',
        '',
      ].join(','),
    );
  });

  it('should ask for a narrower range when there are too many rows', async () => {
    prisma.sellerOrder.count.mockResolvedValue(MAX_REPORT_ROWS + 1);

    const error = await service
      .ordersCsv({ from: '2026-01-01', to: '2026-12-31' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(prisma.sellerOrder.findMany).not.toHaveBeenCalled();
  });

  it('should reject ranges longer than 366 days', async () => {
    const error = await service
      .revenueCsv({ from: '2025-01-01', to: '2026-12-31' })
      .catch((e: unknown) => e);
    expect((error as AppException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it('should write every day of the range plus a total row', async () => {
    (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([
      {
        date: '2026-12-02',
        order_count: 2n,
        revenue: 500000n,
        platform_discount: 20000n,
        shop_discount: 10000n,
      },
    ]);

    const report = await service.revenueCsv({
      from: '2026-12-01',
      to: '2026-12-03',
    });

    expect(parse(report.content)).toEqual([
      '"Ngày (UTC)","Số kiện hoàn tất","Doanh thu (VND)","Giảm giá sàn (VND)","Giảm giá shop (VND)"',
      '"2026-12-01",0,0,0,0',
      '"2026-12-02",2,500000,20000,10000',
      '"2026-12-03",0,0,0,0',
      '"Tổng",2,500000,20000,10000',
    ]);
  });
});
