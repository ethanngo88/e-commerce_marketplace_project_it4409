import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { CheckoutService } from './checkout.service';
import {
  CancelOrderDto,
  CreateOrderDto,
  CreateOrderResponseDto,
  OrderDetailDto,
  OrderPreviewDto,
  OrderSummaryDto,
  PreviewOrderDto,
  QueryOrdersDto,
} from './dto/order.dto';
import { OrdersService } from './orders.service';

const uuidPipe = (label: string) =>
  new ParseUUIDPipe({
    exceptionFactory: () =>
      new AppException(
        ErrorCode.VALIDATION_ERROR,
        `${label} phải là UUID hợp lệ`,
        HttpStatus.BAD_REQUEST,
      ),
  });

const orderIdPipe = uuidPipe('ID đơn hàng');
const sellerOrderIdPipe = uuidPipe('ID kiện hàng');

@ApiTags('Orders')
@ApiBearerAuth()
@Roles(Role.CUSTOMER)
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly orders: OrdersService,
  ) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tính trước tổng tiền đơn hàng trước khi đặt' })
  @ApiResponse({ status: 200, type: OrderPreviewDto })
  @ApiResponse({
    status: 400,
    description: 'CART_EMPTY, ITEMS_NOT_AVAILABLE',
  })
  @ApiResponse({ status: 409, description: 'INSUFFICIENT_STOCK' })
  preview(
    @CurrentUser('id') userId: string,
    @Body() dto: PreviewOrderDto,
  ): Promise<OrderPreviewDto> {
    return this.checkout.preview(userId, dto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo đơn hàng (checkout)' })
  @ApiResponse({ status: 201, type: CreateOrderResponseDto })
  @ApiResponse({
    status: 400,
    description: 'CART_EMPTY, ITEMS_NOT_AVAILABLE, ORDER_TOTAL_EXCEEDED',
  })
  @ApiResponse({ status: 404, description: 'ADDRESS_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INSUFFICIENT_STOCK' })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateOrderDto,
    @Req() req: Request,
  ): Promise<CreateOrderResponseDto> {
    return this.checkout.create(
      userId,
      dto,
      req.ip ?? req.socket?.remoteAddress ?? '127.0.0.1',
    );
  }

  @Get()
  @ApiOperation({ summary: 'Danh sách lịch sử đơn hàng của khách hàng' })
  @ApiResponse({ status: 200, type: [OrderSummaryDto] })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: QueryOrdersDto,
  ): Promise<Paginated<OrderSummaryDto>> {
    return this.orders.listCustomerOrders(userId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết một đơn hàng của khách hàng' })
  @ApiResponse({ status: 200, type: OrderDetailDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  getById(
    @CurrentUser('id') userId: string,
    @Param('id', orderIdPipe) orderId: string,
  ): Promise<OrderDetailDto> {
    return this.orders.getCustomerOrder(userId, orderId);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Hủy toàn bộ đơn hàng khi mọi kiện còn PENDING' })
  @ApiResponse({ status: 200, type: OrderDetailDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INVALID_STATUS_TRANSITION' })
  cancelOrder(
    @CurrentUser('id') userId: string,
    @Param('id', orderIdPipe) orderId: string,
    @Body() dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    return this.orders.cancelOrder(userId, orderId, dto);
  }

  @Post(':id/seller-orders/:sellerOrderId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Hủy một phần đơn hàng còn PENDING' })
  @ApiResponse({ status: 200, type: OrderDetailDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INVALID_STATUS_TRANSITION' })
  cancelSellerOrder(
    @CurrentUser('id') userId: string,
    @Param('id', orderIdPipe) orderId: string,
    @Param('sellerOrderId', sellerOrderIdPipe) sellerOrderId: string,
    @Body() dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    return this.orders.cancelSellerOrder(userId, orderId, sellerOrderId, dto);
  }

  @Post(':id/seller-orders/:sellerOrderId/confirm-received')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xác nhận đã nhận hàng (DELIVERED -> COMPLETED)' })
  @ApiResponse({ status: 200, type: OrderDetailDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INVALID_STATUS_TRANSITION' })
  confirmReceived(
    @CurrentUser('id') userId: string,
    @Param('id', orderIdPipe) orderId: string,
    @Param('sellerOrderId', sellerOrderIdPipe) sellerOrderId: string,
  ): Promise<OrderDetailDto> {
    return this.orders.confirmReceived(userId, orderId, sellerOrderId);
  }
}
