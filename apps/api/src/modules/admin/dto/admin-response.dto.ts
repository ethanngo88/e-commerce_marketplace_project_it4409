import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '../../../common/auth/auth-user';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductStatus,
  RefundMethod,
  RefundStatus,
  SellerOrderStatus,
  SellerStatus,
  UserStatus,
} from '../../../generated/prisma/client';
import { OrderVoucherDto } from '../../orders/dto/order.dto';

export class AdminUserItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  fullName!: string;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;

  @ApiProperty({ enum: Role, isArray: true })
  roles!: Role[];

  @ApiPropertyOptional({ enum: SellerStatus, nullable: true })
  sellerStatus!: SellerStatus | null;

  @ApiProperty()
  createdAt!: Date;
}

export class AdminUserDetailDto extends AdminUserItemDto {
  @ApiProperty()
  orderCount!: number;

  @ApiPropertyOptional({ nullable: true, type: Object })
  seller!: {
    id: string;
    businessName: string;
    phone: string;
    status: SellerStatus;
    storeName: string | null;
    storeSlug: string | null;
  } | null;
}

export class AdminSellerSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  businessName!: string;

  @ApiProperty()
  phone!: string;

  @ApiPropertyOptional({ nullable: true })
  taxCode!: string | null;

  @ApiProperty({ enum: SellerStatus })
  status!: SellerStatus;

  @ApiPropertyOptional({ nullable: true })
  rejectionReason!: string | null;

  @ApiPropertyOptional({ nullable: true })
  approvedAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiPropertyOptional({ nullable: true, type: Object })
  store!: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  } | null;

  @ApiProperty({ type: Object })
  user!: {
    id: string;
    email: string;
    fullName: string;
    status: UserStatus;
  };
}

export class AdminSellerDetailDto {
  @ApiProperty({ type: Object })
  seller!: {
    id: string;
    userId: string;
    businessName: string;
    phone: string;
    taxCode: string | null;
    status: SellerStatus;
    rejectionReason: string | null;
    approvedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  };

  @ApiPropertyOptional({ nullable: true, type: Object })
  store!: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    logoUrl: string | null;
    productCount: number;
    createdAt: Date;
    updatedAt: Date;
  } | null;

  @ApiProperty({ type: Object })
  user!: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    status: UserStatus;
    createdAt: Date;
  };
}

export class AdminProductItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty({ enum: ProductStatus })
  status!: ProductStatus;

  @ApiProperty()
  minPrice!: number;

  @ApiProperty()
  ratingAvg!: number;

  @ApiProperty()
  ratingCount!: number;

  @ApiProperty()
  soldCount!: number;

  @ApiPropertyOptional({ nullable: true })
  thumbnail!: string | null;

  @ApiProperty({ type: Object })
  store!: { id: string; name: string; slug: string };

  @ApiProperty({ type: Object })
  category!: { id: string; name: string; slug: string };

  @ApiProperty()
  createdAt!: Date;
}

export class AdminReviewItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  rating!: number;

  @ApiPropertyOptional({ nullable: true })
  comment!: string | null;

  @ApiProperty()
  isHidden!: boolean;

  @ApiProperty({ type: Object })
  product!: { id: string; name: string; slug: string };

  @ApiProperty({ type: Object })
  user!: { id: string; email: string; fullName: string };

  @ApiProperty()
  createdAt!: Date;
}

export class AdminOrderSummaryDto {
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

  @ApiProperty({ type: Object })
  customer!: { id: string; email: string; fullName: string };

  @ApiProperty()
  sellerOrderCount!: number;

  @ApiPropertyOptional({ enum: PaymentStatus, nullable: true })
  latestPaymentStatus!: PaymentStatus | null;

  @ApiProperty()
  createdAt!: Date;
}

export class AdminSellerOrderDto {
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

  @ApiProperty({ type: Object })
  store!: { id: string; name: string; slug: string };

  @ApiProperty({ type: [Object] })
  items!: Array<{
    id: string;
    productId: string;
    variantId: string;
    productName: string;
    variantName: string;
    sku: string;
    imageUrl: string | null;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
}

export class AdminRefundDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: RefundMethod })
  method!: RefundMethod;

  @ApiProperty()
  amount!: number;

  @ApiProperty({
    enum: RefundStatus,
    description:
      'PENDING: đã gửi sang VNPay nhưng chưa rõ kết quả, cần Admin tra cứu và kết luận',
  })
  status!: RefundStatus;

  @ApiPropertyOptional({ nullable: true })
  providerTxnId!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Lý do bị từ chối hoặc vì sao chưa rõ kết quả',
  })
  message!: string | null;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiPropertyOptional({ nullable: true })
  completedAt!: Date | null;
}

export class AdminPaymentItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty()
  orderCode!: string;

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

  @ApiProperty({
    description:
      'Tổng phải trả lại khách, kể cả phần đã hoàn: tổng tiền các kiện đã hủy của đơn, ' +
      'hoặc bằng `amount` khi khách trả trùng. Bằng 0 khi chưa hủy kiện nào.',
  })
  refundableAmount!: number;

  @ApiProperty({ description: 'Đã hoàn thành công' })
  refundedAmount!: number;

  @ApiProperty({
    description: 'Còn phải hoàn = refundableAmount − refundedAmount',
  })
  outstandingAmount!: number;

  @ApiProperty({
    type: [AdminRefundDto],
    description: 'Các lần hoàn tiền, mới nhất trước',
  })
  refunds!: AdminRefundDto[];

  @ApiProperty()
  createdAt!: Date;
}

export class AdminOrderDetailDto extends AdminOrderSummaryDto {
  @ApiProperty({ type: [OrderVoucherDto] })
  vouchers!: OrderVoucherDto[];

  @ApiProperty()
  shippingName!: string;

  @ApiProperty()
  shippingPhone!: string;

  @ApiProperty()
  shippingAddress!: string;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty({ type: [AdminSellerOrderDto] })
  sellerOrders!: AdminSellerOrderDto[];

  @ApiProperty({ type: [AdminPaymentItemDto] })
  payments!: AdminPaymentItemDto[];
}

export class AdminStatsOverviewDto {
  @ApiProperty()
  userCount!: number;

  @ApiProperty()
  sellerCount!: number;

  @ApiProperty()
  pendingSellerCount!: number;

  @ApiProperty()
  productCount!: number;

  @ApiProperty()
  orderCount!: number;

  @ApiProperty()
  revenue!: number;
}

export class AdminDailyRevenueDto {
  @ApiProperty({ example: '2026-11-29' })
  date!: string;

  @ApiProperty()
  revenue!: number;

  @ApiProperty()
  orderCount!: number;
}

export class AdminTopStoreDto {
  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  revenue!: number;

  @ApiProperty()
  orderCount!: number;
}
