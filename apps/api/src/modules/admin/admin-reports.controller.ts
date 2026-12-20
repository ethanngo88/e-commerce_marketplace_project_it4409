import { Controller, Get, Header, Query, StreamableFile } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuditAction,
  AuditLog,
  AuditTarget,
} from '../../common/audit/audit-log.decorator';
import { Role } from '../../common/auth/auth-user';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminReportsService, CsvReport } from './admin-reports.service';
import {
  AdminOrdersReportQueryDto,
  AdminRevenueQueryDto,
} from './dto/admin-query.dto';

function csvFile(report: CsvReport): StreamableFile {
  return new StreamableFile(report.content, {
    type: 'text/csv; charset=utf-8',
    disposition: `attachment; filename="${report.filename}"`,
    length: report.content.length,
  });
}

@ApiTags('Admin Reports')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/reports')
export class AdminReportsController {
  constructor(private readonly reports: AdminReportsService) {}

  @Get('orders.csv')
  @Header('Cache-Control', 'no-store')
  @AuditLog({
    action: AuditAction.REPORT_EXPORTED,
    targetType: AuditTarget.REPORT,
    targetId: 'orders',
  })
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Xuất CSV kiện hàng đặt trong khoảng ngày (tối đa 366 ngày)',
  })
  @ApiResponse({ status: 200, description: 'File CSV (UTF-8 có BOM)' })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  async orders(
    @Query() query: AdminOrdersReportQueryDto,
  ): Promise<StreamableFile> {
    return csvFile(await this.reports.ordersCsv(query));
  }

  @Get('revenue.csv')
  @Header('Cache-Control', 'no-store')
  @AuditLog({
    action: AuditAction.REPORT_EXPORTED,
    targetType: AuditTarget.REPORT,
    targetId: 'revenue',
  })
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Xuất CSV doanh thu theo ngày (tối đa 366 ngày)',
  })
  @ApiResponse({ status: 200, description: 'File CSV (UTF-8 có BOM)' })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  async revenue(@Query() query: AdminRevenueQueryDto): Promise<StreamableFile> {
    return csvFile(await this.reports.revenueCsv(query));
  }
}
