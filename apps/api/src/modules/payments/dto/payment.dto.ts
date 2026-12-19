import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod, PaymentStatus } from '../../../generated/prisma/client';

export class PaymentDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty({ enum: PaymentMethod })
  method!: PaymentMethod;

  @ApiProperty()
  amount!: number;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiPropertyOptional({ nullable: true })
  providerTxnId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  expiresAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  paidAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;
}

export class RetryPaymentResponseDto {
  @ApiProperty({ type: PaymentDto })
  payment!: PaymentDto;

  @ApiProperty()
  paymentUrl!: string;
}

export class VnpayReturnResponseDto {
  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty()
  orderCode!: string;

  @ApiProperty()
  success!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: 'bạn đã hủy giao dịch',
    description: 'Lý do thất bại theo mã lỗi VNPay; null khi thành công',
  })
  message!: string | null;
}

export class VnpayIpnResponseDto {
  @ApiProperty({ example: '00' })
  RspCode!: string;

  @ApiProperty({ example: 'Confirm Success' })
  Message!: string;
}
