import {
  Body,
  Controller,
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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { ProductStatus } from '../../generated/prisma/client';
import { AdminAccountsService } from './admin-accounts.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminOrdersService } from './admin-orders.service';
import { AdminPaymentsService } from './admin-payments.service';
import { AdminStatsService } from './admin-stats.service';
import {
  AdminCancelSellerOrderDto,
  AdminRefundPaymentDto,
  AdminResolveRefundDto,
  UpdateAdminProductStatusDto,
  UpdateReviewVisibilityDto,
  UpdateUserStatusDto,
} from './dto/admin-action.dto';
import {
  AdminOrdersQueryDto,
  AdminPaymentsQueryDto,
  AdminProductsQueryDto,
  AdminRevenueQueryDto,
  AdminReviewsQueryDto,
  AdminSellersQueryDto,
  AdminTopStoresQueryDto,
  AdminUsersQueryDto,
} from './dto/admin-query.dto';
import {
  AdminDailyRevenueDto,
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
  AdminPaymentItemDto,
  AdminProductItemDto,
  AdminReviewItemDto,
  AdminSellerDetailDto,
  AdminSellerOrderDto,
  AdminSellerSummaryDto,
  AdminStatsOverviewDto,
  AdminTopStoreDto,
  AdminUserDetailDto,
  AdminUserItemDto,
} from './dto/admin-response.dto';

const uuidPipe = (label: string) =>
  new ParseUUIDPipe({
    exceptionFactory: () =>
      new AppException(
        ErrorCode.VALIDATION_ERROR,
        `${label} phải là UUID hợp lệ`,
        HttpStatus.BAD_REQUEST,
      ),
  });

const userIdPipe = uuidPipe('ID người dùng');
const sellerIdPipe = uuidPipe('ID người bán');
const productIdPipe = uuidPipe('ID sản phẩm');
const reviewIdPipe = uuidPipe('ID đánh giá');
const orderIdPipe = uuidPipe('ID đơn hàng');
const sellerOrderIdPipe = uuidPipe('ID kiện hàng');
const paymentIdPipe = uuidPipe('ID thanh toán');
const refundIdPipe = uuidPipe('ID yêu cầu hoàn tiền');

@ApiTags('Admin')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly accounts: AdminAccountsService,
    private readonly moderation: AdminModerationService,
    private readonly orders: AdminOrdersService,
    private readonly payments: AdminPaymentsService,
    private readonly stats: AdminStatsService,
  ) {}

  // ===========================================================================
  // 14.1 NGƯỜI DÙNG
  // ===========================================================================

  @Get('users')
  @ApiOperation({ summary: 'Danh sách người dùng toàn hệ thống' })
  @ApiResponse({ status: 200, type: [AdminUserItemDto] })
  listUsers(
    @Query() query: AdminUsersQueryDto,
  ): Promise<Paginated<AdminUserItemDto>> {
    return this.accounts.listUsers(query);
  }

  @Get('users/:id')
  @ApiOperation({ summary: 'Chi tiết người dùng kèm số đơn và hồ sơ seller' })
  @ApiResponse({ status: 200, type: AdminUserDetailDto })
  @ApiResponse({ status: 404, description: 'USER_NOT_FOUND' })
  getUserDetail(
    @Param('id', userIdPipe) userId: string,
  ): Promise<AdminUserDetailDto> {
    return this.accounts.getUserDetail(userId);
  }

  @Patch('users/:id/status')
  @AuditLog({
    action: AuditAction.USER_STATUS_UPDATED,
    targetType: AuditTarget.USER,
  })
  @ApiOperation({
    summary: 'Khóa hoặc mở khóa tài khoản (khi khóa sẽ thu hồi mọi phiên)',
  })
  @ApiResponse({ status: 200, type: AdminUserItemDto })
  @ApiResponse({ status: 400, description: 'CANNOT_BAN_SELF' })
  @ApiResponse({ status: 404, description: 'USER_NOT_FOUND' })
  updateUserStatus(
    @CurrentUser('id') adminUserId: string,
    @Param('id', userIdPipe) targetUserId: string,
    @Body() dto: UpdateUserStatusDto,
  ): Promise<AdminUserItemDto> {
    return this.accounts.updateUserStatus(adminUserId, targetUserId, dto);
  }

  // ===========================================================================
  // 14.2 NGƯỜI BÁN (PATCH /api/admin/sellers/:id/status đăng ký ở SellersModule)
  // ===========================================================================

  @Get('sellers')
  @ApiOperation({ summary: 'Danh sách hồ sơ người bán' })
  @ApiResponse({ status: 200, type: [AdminSellerSummaryDto] })
  listSellers(
    @Query() query: AdminSellersQueryDto,
  ): Promise<Paginated<AdminSellerSummaryDto>> {
    return this.accounts.listSellers(query);
  }

  @Get('sellers/:id')
  @ApiOperation({ summary: 'Chi tiết hồ sơ người bán, cửa hàng và tài khoản' })
  @ApiResponse({ status: 200, type: AdminSellerDetailDto })
  @ApiResponse({ status: 404, description: 'SELLER_NOT_FOUND' })
  getSellerDetail(
    @Param('id', sellerIdPipe) sellerId: string,
  ): Promise<AdminSellerDetailDto> {
    return this.accounts.getSellerDetail(sellerId);
  }

  // ===========================================================================
  // 14.3 SẢN PHẨM & REVIEW
  // ===========================================================================

  @Get('products')
  @ApiOperation({ summary: 'Danh sách toàn bộ sản phẩm mọi trạng thái' })
  @ApiResponse({ status: 200, type: [AdminProductItemDto] })
  listProducts(
    @Query() query: AdminProductsQueryDto,
  ): Promise<Paginated<AdminProductItemDto>> {
    return this.moderation.listProducts(query);
  }

  @Patch('products/:id/status')
  @AuditLog({
    action: AuditAction.PRODUCT_STATUS_UPDATED,
    targetType: AuditTarget.PRODUCT,
  })
  @ApiOperation({ summary: 'Cấm (BANNED) hoặc gỡ cấm (HIDDEN) sản phẩm' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 404, description: 'PRODUCT_NOT_FOUND' })
  updateProductStatus(
    @Param('id', productIdPipe) productId: string,
    @Body() dto: UpdateAdminProductStatusDto,
  ): Promise<{ id: string; status: ProductStatus }> {
    return this.moderation.updateProductStatus(productId, dto);
  }

  @Get('reviews')
  @ApiOperation({ summary: 'Danh sách đánh giá để kiểm duyệt' })
  @ApiResponse({ status: 200, type: [AdminReviewItemDto] })
  listReviews(
    @Query() query: AdminReviewsQueryDto,
  ): Promise<Paginated<AdminReviewItemDto>> {
    return this.moderation.listReviews(query);
  }

  @Patch('reviews/:id/visibility')
  @AuditLog({
    action: AuditAction.REVIEW_VISIBILITY_UPDATED,
    targetType: AuditTarget.REVIEW,
  })
  @ApiOperation({
    summary: 'Ẩn hoặc hiện đánh giá và tự tính lại rating sản phẩm',
  })
  @ApiResponse({ status: 200, type: AdminReviewItemDto })
  @ApiResponse({ status: 404, description: 'REVIEW_NOT_FOUND' })
  updateReviewVisibility(
    @Param('id', reviewIdPipe) reviewId: string,
    @Body() dto: UpdateReviewVisibilityDto,
  ): Promise<AdminReviewItemDto> {
    return this.moderation.updateReviewVisibility(reviewId, dto);
  }

  // ===========================================================================
  // 14.4 ĐƠN HÀNG & THANH TOÁN
  // ===========================================================================

  @Get('orders')
  @ApiOperation({ summary: 'Danh sách toàn bộ đơn hàng' })
  @ApiResponse({ status: 200, type: [AdminOrderSummaryDto] })
  listOrders(
    @Query() query: AdminOrdersQueryDto,
  ): Promise<Paginated<AdminOrderSummaryDto>> {
    return this.orders.listOrders(query);
  }

  @Get('orders/:id')
  @ApiOperation({
    summary: 'Chi tiết đơn hàng gồm mọi seller order và thanh toán',
  })
  @ApiResponse({ status: 200, type: AdminOrderDetailDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  getOrderDetail(
    @Param('id', orderIdPipe) orderId: string,
  ): Promise<AdminOrderDetailDto> {
    return this.orders.getOrderDetail(orderId);
  }

  @Post('seller-orders/:id/cancel')
  @AuditLog({
    action: AuditAction.SELLER_ORDER_CANCELLED,
    targetType: AuditTarget.SELLER_ORDER,
  })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Hủy một kiện hàng (PENDING hoặc CONFIRMED)' })
  @ApiResponse({ status: 200, type: AdminSellerOrderDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INVALID_STATUS_TRANSITION' })
  cancelSellerOrder(
    @Param('id', sellerOrderIdPipe) sellerOrderId: string,
    @Body() dto: AdminCancelSellerOrderDto,
  ): Promise<AdminSellerOrderDto> {
    return this.orders.cancelSellerOrder(sellerOrderId, dto);
  }

  @Post('seller-orders/:id/complete')
  @AuditLog({
    action: AuditAction.SELLER_ORDER_COMPLETED,
    targetType: AuditTarget.SELLER_ORDER,
  })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Hoàn tất kiện hàng thay khách (DELIVERED → COMPLETED)',
  })
  @ApiResponse({ status: 200, type: AdminSellerOrderDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INVALID_STATUS_TRANSITION' })
  completeSellerOrder(
    @Param('id', sellerOrderIdPipe) sellerOrderId: string,
  ): Promise<AdminSellerOrderDto> {
    return this.orders.completeSellerOrder(sellerOrderId);
  }

  @Get('payments')
  @ApiOperation({ summary: 'Danh sách giao dịch thanh toán' })
  @ApiResponse({ status: 200, type: [AdminPaymentItemDto] })
  listPayments(
    @Query() query: AdminPaymentsQueryDto,
  ): Promise<Paginated<AdminPaymentItemDto>> {
    return this.payments.listPayments(query);
  }

  @Patch('payments/:id/refund')
  @AuditLog({
    action: AuditAction.PAYMENT_REFUNDED,
    targetType: AuditTarget.PAYMENT,
  })
  @ApiOperation({
    summary: 'Xác nhận đã hoàn tiền thủ công (REFUND_PENDING → REFUNDED)',
  })
  @ApiResponse({ status: 200, type: AdminPaymentItemDto })
  @ApiResponse({ status: 404, description: 'PAYMENT_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description: 'INVALID_STATUS_TRANSITION, REFUND_IN_PROGRESS',
  })
  refundPayment(
    @CurrentUser('id') adminId: string,
    @Param('id', paymentIdPipe) paymentId: string,
    @Body() dto: AdminRefundPaymentDto,
  ): Promise<AdminPaymentItemDto> {
    return this.payments.refundPayment(adminId, paymentId, dto);
  }

  @Post('payments/:id/refund/vnpay')
  @HttpCode(HttpStatus.OK)
  @AuditLog({
    action: AuditAction.PAYMENT_REFUND_REQUESTED,
    targetType: AuditTarget.PAYMENT,
  })
  @ApiOperation({
    summary: 'Hoàn phần còn thiếu cho khách qua API hoàn tiền của VNPay',
    description:
      'Trả 200 cả khi VNPay từ chối hoặc chưa rõ kết quả: xem `status` và `message` ' +
      'của phần tử đầu trong `refunds`.',
  })
  @ApiResponse({ status: 200, type: AdminPaymentItemDto })
  @ApiResponse({ status: 404, description: 'PAYMENT_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description:
      'INVALID_STATUS_TRANSITION, PAYMENT_METHOD_NOT_ONLINE, REFUND_IN_PROGRESS',
  })
  @ApiResponse({
    status: 503,
    description: 'SERVICE_UNAVAILABLE (VNPay chưa cấu hình)',
  })
  refundPaymentViaVnpay(
    @CurrentUser('id') adminId: string,
    @Param('id', paymentIdPipe) paymentId: string,
    @Body() dto: AdminRefundPaymentDto,
  ): Promise<AdminPaymentItemDto> {
    return this.payments.refundPaymentViaVnpay(adminId, paymentId, dto);
  }

  @Patch('payments/:id/refunds/:refundId')
  @AuditLog({
    action: AuditAction.PAYMENT_REFUND_RESOLVED,
    targetType: AuditTarget.PAYMENT,
  })
  @ApiOperation({
    summary:
      'Kết luận một yêu cầu hoàn VNPay chưa rõ kết quả, sau khi tra cứu trên cổng VNPay',
  })
  @ApiResponse({ status: 200, type: AdminPaymentItemDto })
  @ApiResponse({ status: 404, description: 'REFUND_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description: 'INVALID_STATUS_TRANSITION, REFUND_IN_PROGRESS',
  })
  resolveRefund(
    @Param('id', paymentIdPipe) paymentId: string,
    @Param('refundId', refundIdPipe) refundId: string,
    @Body() dto: AdminResolveRefundDto,
  ): Promise<AdminPaymentItemDto> {
    return this.payments.resolveRefund(paymentId, refundId, dto);
  }

  // ===========================================================================
  // 14.5 THỐNG KÊ
  // ===========================================================================

  @Get('stats/overview')
  @ApiOperation({
    summary: 'Thống kê tổng quan toàn sàn (cache Redis 30 giây)',
  })
  @ApiResponse({ status: 200, type: AdminStatsOverviewDto })
  getOverviewStats(): Promise<AdminStatsOverviewDto> {
    return this.stats.getOverviewStats();
  }

  @Get('stats/revenue')
  @ApiOperation({ summary: 'Doanh thu toàn sàn theo ngày (tối đa 90 ngày)' })
  @ApiResponse({ status: 200, type: [AdminDailyRevenueDto] })
  getDailyRevenue(
    @Query() query: AdminRevenueQueryDto,
  ): Promise<AdminDailyRevenueDto[]> {
    return this.stats.getDailyRevenue(query);
  }

  @Get('stats/top-stores')
  @ApiOperation({ summary: 'Top cửa hàng có doanh thu cao nhất' })
  @ApiResponse({ status: 200, type: [AdminTopStoreDto] })
  getTopStores(
    @Query() query: AdminTopStoresQueryDto,
  ): Promise<AdminTopStoreDto[]> {
    return this.stats.getTopStores(query);
  }
}
