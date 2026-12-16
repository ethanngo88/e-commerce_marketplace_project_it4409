import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { ApprovedSellerGuard } from '../../common/guards/approved-seller.guard';
import { Paginated } from '../../common/pagination/paginated';
import {
  QuerySellerOrdersDto,
  SellerOrderDto,
  UpdateSellerOrderStatusDto,
} from './dto/order.dto';
import { OrdersService } from './orders.service';

const sellerOrderIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID kiện hàng phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

@ApiTags('Seller Orders')
@ApiBearerAuth()
@UseGuards(ApprovedSellerGuard)
@Controller('seller/orders')
export class SellerOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách đơn hàng của cửa hàng' })
  @ApiResponse({ status: 200, type: [SellerOrderDto] })
  list(
    @CurrentStore('storeId') storeId: string,
    @Query() query: QuerySellerOrdersDto,
  ): Promise<Paginated<SellerOrderDto>> {
    return this.orders.listSellerOrders(storeId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết kiện hàng của cửa hàng' })
  @ApiResponse({ status: 200, type: SellerOrderDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  getById(
    @CurrentStore('storeId') storeId: string,
    @Param('id', sellerOrderIdPipe) sellerOrderId: string,
  ): Promise<SellerOrderDto> {
    return this.orders.getSellerOrder(storeId, sellerOrderId);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Cập nhật trạng thái xử lý kiện hàng' })
  @ApiResponse({ status: 200, type: SellerOrderDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description: 'INVALID_STATUS_TRANSITION, ORDER_NOT_PAID',
  })
  updateStatus(
    @CurrentStore('storeId') storeId: string,
    @Param('id', sellerOrderIdPipe) sellerOrderId: string,
    @Body() dto: UpdateSellerOrderStatusDto,
  ): Promise<SellerOrderDto> {
    return this.orders.updateSellerOrderStatus(storeId, sellerOrderId, dto);
  }
}
