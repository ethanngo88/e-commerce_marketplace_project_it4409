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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { ApprovedSellerGuard } from '../../common/guards/approved-seller.guard';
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

function shopOwner(storeId: string): VoucherOwner {
  return { scope: VoucherScope.SHOP, storeId };
}

@ApiTags('Seller Vouchers')
@ApiBearerAuth()
@UseGuards(ApprovedSellerGuard)
@Controller('seller/vouchers')
export class SellerVouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách mã giảm giá của cửa hàng' })
  @ApiResponse({ status: 200, type: [VoucherDto] })
  list(
    @CurrentStore('storeId') storeId: string,
    @Query() query: VoucherListQueryDto,
  ): Promise<Paginated<VoucherDto>> {
    return this.vouchers.list(shopOwner(storeId), query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo mã giảm giá của cửa hàng' })
  @ApiResponse({ status: 201, type: VoucherDto })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  @ApiResponse({ status: 409, description: 'VOUCHER_CODE_TAKEN' })
  create(
    @CurrentStore('storeId') storeId: string,
    @Body() dto: CreateVoucherDto,
  ): Promise<VoucherDto> {
    return this.vouchers.create(shopOwner(storeId), dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Sửa mã giảm giá của cửa hàng (không đổi được mã)' })
  @ApiResponse({ status: 200, type: VoucherDto })
  @ApiResponse({ status: 404, description: 'VOUCHER_NOT_FOUND' })
  update(
    @CurrentStore('storeId') storeId: string,
    @Param('id', voucherIdPipe) voucherId: string,
    @Body() dto: UpdateVoucherDto,
  ): Promise<VoucherDto> {
    return this.vouchers.update(shopOwner(storeId), voucherId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa mã giảm giá của cửa hàng chưa từng được dùng' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'VOUCHER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'VOUCHER_IN_USE' })
  remove(
    @CurrentStore('storeId') storeId: string,
    @Param('id', voucherIdPipe) voucherId: string,
  ): Promise<void> {
    return this.vouchers.remove(shopOwner(storeId), voucherId);
  }
}
