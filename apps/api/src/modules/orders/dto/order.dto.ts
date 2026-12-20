import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { trimOptional } from '../../../common/dto/transforms';
import { PageQueryDto } from '../../../common/pagination/page-query.dto';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SellerOrderStatus,
} from '../../../generated/prisma/client';
import {
  AppliedVoucherDto,
  MAX_VOUCHER_CODES_PER_ORDER,
  normalizeVoucherCode,
  VOUCHER_CODE_PATTERN,
} from '../../vouchers/dto/voucher.dto';

export class PreviewOrderDto {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 50 })
  @IsArray({ message: 'cartItemIds phải là danh sách' })
  @ArrayMinSize(1, { message: 'Vui lòng chọn ít nhất 1 sản phẩm' })
  @ArrayMaxSize(50, { message: 'Chỉ có thể đặt tối đa 50 mục trong một đơn' })
  @IsUUID('4', { each: true, message: 'Mỗi cartItemId phải là UUID hợp lệ' })
  cartItemIds!: string[];

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_VOUCHER_CODES_PER_ORDER,
    description:
      'Mã giảm giá: tối đa 1 mã của sàn và 1 mã cho mỗi cửa hàng. Không phân biệt hoa thường.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map(normalizeVoucherCode) : value,
  )
  @IsArray({ message: 'voucherCodes phải là danh sách' })
  @ArrayMaxSize(MAX_VOUCHER_CODES_PER_ORDER, {
    message: 'Một đơn dùng được tối đa 1 mã của sàn và 1 mã cho mỗi cửa hàng',
  })
  @IsString({ each: true, message: 'Mỗi mã giảm giá phải là chuỗi ký tự' })
  @Matches(VOUCHER_CODE_PATTERN, {
    each: true,
    message: 'Mã giảm giá gồm 4–20 ký tự chữ không dấu hoặc số',
  })
  voucherCodes?: string[];
}

export class CreateOrderDto extends PreviewOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4', { message: 'addressId phải là UUID hợp lệ' })
  addressId!: string;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod, {
    message: 'paymentMethod phải là COD hoặc VNPAY',
  })
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsString({ message: 'Ghi chú phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'Ghi chú tối đa 500 ký tự' })
  note?: string;
}

export class CancelOrderDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsString({ message: 'Lý do hủy phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'Lý do hủy tối đa 500 ký tự' })
  reason?: string;
}

export enum SellerTargetOrderStatus {
  CONFIRMED = 'CONFIRMED',
  SHIPPING = 'SHIPPING',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
}

export class UpdateSellerOrderStatusDto {
  @ApiProperty({ enum: SellerTargetOrderStatus })
  @IsEnum(SellerTargetOrderStatus, {
    message: 'status phải là CONFIRMED, SHIPPING, DELIVERED hoặc CANCELLED',
  })
  status!: SellerTargetOrderStatus;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsString({ message: 'Lý do phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'Lý do tối đa 500 ký tự' })
  reason?: string;
}

export class QueryOrdersDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: OrderStatus })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsEnum(OrderStatus, {
    message:
      'status phải là PENDING_PAYMENT, PROCESSING, COMPLETED hoặc CANCELLED',
  })
  status?: OrderStatus;
}

export class QuerySellerOrdersDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: SellerOrderStatus })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsEnum(SellerOrderStatus, {
    message:
      'status phải là PENDING, CONFIRMED, SHIPPING, DELIVERED, COMPLETED hoặc CANCELLED',
  })
  status?: SellerOrderStatus;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptional(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tối đa 100 ký tự' })
  q?: string;
}

export class OrderStoreDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;
}

export class OrderPreviewItemDto {
  @ApiProperty({ format: 'uuid' })
  cartItemId!: string;

  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  variantName!: string;

  @ApiProperty()
  sku!: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiProperty()
  unitPrice!: number;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  lineTotal!: number;
}

export class OrderPreviewGroupDto {
  @ApiProperty({ type: OrderStoreDto })
  store!: OrderStoreDto;

  @ApiProperty({ type: [OrderPreviewItemDto] })
  items!: OrderPreviewItemDto[];

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  shippingFee!: number;

  @ApiProperty({ description: 'Giảm từ mã của shop' })
  shopDiscount!: number;

  @ApiProperty({ description: 'Phần mã của sàn phân bổ cho phần đơn này' })
  platformDiscount!: number;

  @ApiProperty({
    description: 'subtotal + shippingFee - shopDiscount - platformDiscount',
  })
  total!: number;

  @ApiPropertyOptional({ type: AppliedVoucherDto, nullable: true })
  shopVoucher!: AppliedVoucherDto | null;
}

export class OrderPreviewDto {
  @ApiProperty({ type: [OrderPreviewGroupDto] })
  groups!: OrderPreviewGroupDto[];

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  shippingFee!: number;

  @ApiProperty()
  shopDiscount!: number;

  @ApiProperty()
  platformDiscount!: number;

  @ApiProperty({ description: 'Số tiền khách phải trả' })
  total!: number;

  @ApiPropertyOptional({ type: AppliedVoucherDto, nullable: true })
  platformVoucher!: AppliedVoucherDto | null;
}

export class OrderShippingDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty()
  address!: string;
}

export class OrderItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  variantName!: string;

  @ApiProperty()
  sku!: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiProperty()
  unitPrice!: number;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  lineTotal!: number;

  @ApiProperty()
  reviewed!: boolean;
}

export class OrderDetailSellerOrderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty({ enum: SellerOrderStatus })
  status!: SellerOrderStatus;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  shippingFee!: number;

  @ApiProperty()
  shopDiscount!: number;

  @ApiProperty()
  platformDiscount!: number;

  @ApiProperty()
  total!: number;

  @ApiPropertyOptional({ nullable: true })
  cancelReason!: string | null;

  @ApiPropertyOptional({ nullable: true })
  confirmedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  shippedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  deliveredAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  completedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty({ type: OrderStoreDto })
  store!: OrderStoreDto;

  @ApiProperty({ type: [OrderItemDto] })
  items!: OrderItemDto[];
}

export class OrderPaymentInfoDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiPropertyOptional({ nullable: true })
  expiresAt!: Date | null;
}

export class OrderRefundDto {
  @ApiProperty({ description: 'Tiền đang chờ hoàn cho khách (VND)' })
  pendingAmount!: number;

  @ApiProperty({ description: 'Tiền đã hoàn cho khách (VND)' })
  refundedAmount!: number;
}

/** Voucher đã dùng trong đơn, kèm phần đơn được giảm và trạng thái trả lượt. */
export class OrderVoucherDto extends AppliedVoucherDto {
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Phần đơn được giảm (mã của shop); null với mã của sàn',
  })
  sellerOrderId!: string | null;

  @ApiProperty({
    description: 'true khi đơn/phần đơn đã hủy và lượt dùng đã được trả lại',
  })
  released!: boolean;
}

export class OrderSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty({ enum: PaymentMethod })
  paymentMethod!: PaymentMethod;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  shippingFee!: number;

  @ApiProperty()
  shopDiscount!: number;

  @ApiProperty()
  platformDiscount!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  sellerOrderCount!: number;

  @ApiPropertyOptional({ enum: PaymentStatus, nullable: true })
  latestPaymentStatus!: PaymentStatus | null;

  @ApiPropertyOptional({ nullable: true })
  paymentExpiresAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;
}

export class OrderDetailDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty({ enum: PaymentMethod })
  paymentMethod!: PaymentMethod;

  @ApiProperty({ type: OrderShippingDto })
  shipping!: OrderShippingDto;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  shippingFee!: number;

  @ApiProperty()
  shopDiscount!: number;

  @ApiProperty()
  platformDiscount!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty({ type: [OrderVoucherDto] })
  vouchers!: OrderVoucherDto[];

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiPropertyOptional({ type: OrderPaymentInfoDto, nullable: true })
  payment!: OrderPaymentInfoDto | null;

  @ApiPropertyOptional({
    type: OrderRefundDto,
    nullable: true,
    description: 'null khi đơn không có khoản nào phải hoàn',
  })
  refund!: OrderRefundDto | null;

  @ApiProperty({ type: [OrderDetailSellerOrderDto] })
  sellerOrders!: OrderDetailSellerOrderDto[];

  @ApiProperty()
  createdAt!: Date;
}

export class CreateOrderResponseDto {
  @ApiProperty({ type: OrderDetailDto })
  order!: OrderDetailDto;

  @ApiPropertyOptional({ nullable: true })
  paymentUrl!: string | null;
}

export class SellerOrderItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  variantName!: string;

  @ApiProperty()
  sku!: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiProperty()
  unitPrice!: number;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  lineTotal!: number;
}

export class SellerOrderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  orderCode!: string;

  @ApiProperty({ enum: SellerOrderStatus })
  status!: SellerOrderStatus;

  @ApiProperty({ enum: PaymentMethod })
  paymentMethod!: PaymentMethod;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  shippingFee!: number;

  @ApiProperty({ description: 'Giảm từ mã của shop (shop chịu)' })
  shopDiscount!: number;

  @ApiProperty({ description: 'Giảm từ mã của sàn (sàn trả lại cho shop)' })
  platformDiscount!: number;

  @ApiProperty({ description: 'Số tiền khách trả cho phần đơn' })
  total!: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Mã của shop đã dùng cho phần đơn',
  })
  shopVoucherCode!: string | null;

  @ApiProperty({ type: OrderShippingDto })
  shipping!: OrderShippingDto;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiPropertyOptional({ nullable: true })
  cancelReason!: string | null;

  @ApiPropertyOptional({ nullable: true })
  confirmedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  shippedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  deliveredAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  completedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: OrderStoreDto })
  store!: OrderStoreDto;

  @ApiProperty({ type: [SellerOrderItemDto] })
  items!: SellerOrderItemDto[];
}
