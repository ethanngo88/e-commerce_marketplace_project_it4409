import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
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
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { VoucherScope } from '../../generated/prisma/client';
import {
  CreateVoucherDto,
  UpdateVoucherDto,
  VoucherDto,
  VoucherListQueryDto,
} from './dto/voucher.dto';
import { VoucherOwner, VouchersService } from './vouchers.service';

const voucherIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID mã giảm giá phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

const PLATFORM_OWNER: VoucherOwner = { scope: VoucherScope.PLATFORM };

@ApiTags('Admin Vouchers')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/vouchers')
export class AdminVouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách mã giảm giá của sàn' })
  @ApiResponse({ status: 200, type: [VoucherDto] })
  list(@Query() query: VoucherListQueryDto): Promise<Paginated<VoucherDto>> {
    return this.vouchers.list(PLATFORM_OWNER, query);
  }

  @Post()
  @AuditLog({
    action: AuditAction.VOUCHER_CREATED,
    targetType: AuditTarget.VOUCHER,
  })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo mã giảm giá của sàn' })
  @ApiResponse({ status: 201, type: VoucherDto })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  @ApiResponse({ status: 409, description: 'VOUCHER_CODE_TAKEN' })
  create(@Body() dto: CreateVoucherDto): Promise<VoucherDto> {
    return this.vouchers.create(PLATFORM_OWNER, dto);
  }

  @Patch(':id')
  @AuditLog({
    action: AuditAction.VOUCHER_UPDATED,
    targetType: AuditTarget.VOUCHER,
  })
  @ApiOperation({ summary: 'Sửa mã giảm giá của sàn (không đổi được mã)' })
  @ApiResponse({ status: 200, type: VoucherDto })
  @ApiResponse({ status: 404, description: 'VOUCHER_NOT_FOUND' })
  update(
    @Param('id', voucherIdPipe) voucherId: string,
    @Body() dto: UpdateVoucherDto,
  ): Promise<VoucherDto> {
    return this.vouchers.update(PLATFORM_OWNER, voucherId, dto);
  }

  @Delete(':id')
  @AuditLog({
    action: AuditAction.VOUCHER_DELETED,
    targetType: AuditTarget.VOUCHER,
  })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa mã giảm giá của sàn chưa từng được dùng' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'VOUCHER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'VOUCHER_IN_USE' })
  remove(@Param('id', voucherIdPipe) voucherId: string): Promise<void> {
    return this.vouchers.remove(PLATFORM_OWNER, voucherId);
  }
}
