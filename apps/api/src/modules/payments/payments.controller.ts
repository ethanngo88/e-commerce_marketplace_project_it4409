import {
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
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RawResponse } from '../../common/decorators/raw-response.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  PaymentDto,
  RetryPaymentResponseDto,
  VnpayIpnResponseDto,
  VnpayReturnResponseDto,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

const orderIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID đơn hàng phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

/**
 * IPN đến từ server của VNPay nên mọi giao dịch của hệ thống dùng chung một IP.
 * Giới hạn 100 req/phút của toàn ứng dụng sẽ trả 429 (không đúng định dạng
 * `{ RspCode, Message }`) và làm VNPay phải gửi lại, trong khi endpoint này đã
 * được bảo vệ bằng chữ ký HMAC: sai chữ ký là trả `97` trước khi đụng database.
 */
const IPN_THROTTLE = { default: { limit: 1_000, ttl: 60_000 } };

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('order/:orderId')
  @ApiBearerAuth()
  @Roles(Role.CUSTOMER)
  @ApiOperation({ summary: 'Xem trạng thái thanh toán hiện tại của đơn hàng' })
  @ApiResponse({ status: 200, type: PaymentDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  getOrderPayment(
    @CurrentUser('id') userId: string,
    @Param('orderId', orderIdPipe) orderId: string,
  ): Promise<PaymentDto> {
    return this.payments.getOrderPayment(userId, orderId);
  }

  @Post('order/:orderId/retry')
  @ApiBearerAuth()
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo giao dịch thanh toán mới cho đơn còn hạn' })
  @ApiResponse({ status: 201, type: RetryPaymentResponseDto })
  @ApiResponse({ status: 404, description: 'ORDER_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description:
      'ORDER_ALREADY_PAID, PAYMENT_EXPIRED, PAYMENT_METHOD_NOT_ONLINE',
  })
  retryPayment(
    @CurrentUser('id') userId: string,
    @Param('orderId', orderIdPipe) orderId: string,
    @Req() req: Request,
  ): Promise<RetryPaymentResponseDto> {
    return this.payments.retryPayment(
      userId,
      orderId,
      req.ip ?? req.socket?.remoteAddress ?? '127.0.0.1',
    );
  }

  @Get('vnpay/ipn')
  @Public()
  @Throttle(IPN_THROTTLE)
  @RawResponse()
  @ApiOperation({ summary: 'VNPay server-to-server IPN callback' })
  @ApiResponse({ status: 200, type: VnpayIpnResponseDto })
  handleVnpayIpn(
    @Query() query: Record<string, unknown>,
  ): Promise<VnpayIpnResponseDto> {
    return this.payments.handleVnpayIpn(query);
  }

  @Get('vnpay/return')
  @Public()
  @ApiOperation({ summary: 'Xác thực chữ ký URL return từ VNPay' })
  @ApiResponse({ status: 200, type: VnpayReturnResponseDto })
  @ApiResponse({ status: 400, description: 'INVALID_SIGNATURE' })
  @ApiResponse({ status: 404, description: 'PAYMENT_NOT_FOUND' })
  verifyVnpayReturn(
    @Query() query: Record<string, unknown>,
  ): Promise<VnpayReturnResponseDto> {
    return this.payments.verifyVnpayReturn(query);
  }
}
