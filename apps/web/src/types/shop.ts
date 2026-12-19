import type {
  AuthUserProfile,
  NotificationItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Role,
  SellerOrderStatus,
  SellerStatus,
} from "@/types/admin";
import type { AppliedVoucher, OrderVoucher } from "@/types/voucher";

export type {
  AuthUserProfile,
  NotificationItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Role,
  SellerOrderStatus,
  SellerStatus,
};

export interface CategoryItem {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  sortOrder: number;
}

export interface CategoryTreeItem extends CategoryItem {
  children: CategoryItem[];
}

export interface CategoryDetail extends CategoryItem {
  parent: { id: string; name: string; slug: string } | null;
  children: CategoryItem[];
}

export interface ProductStoreSummary {
  id: string;
  name: string;
  slug: string;
}

export interface ProductSummary {
  id: string;
  name: string;
  slug: string;
  thumbnailUrl: string | null;
  minPrice: number;
  ratingAvg: number;
  ratingCount: number;
  soldCount: number;
  store: ProductStoreSummary;
}

export interface ProductImage {
  id: string;
  url: string;
  sortOrder: number;
}

export interface ProductVariantPublic {
  id: string;
  sku: string;
  name: string;
  attributes: Record<string, unknown>;
  price: number;
  stock: number;
}

export interface ProductDetail extends ProductSummary {
  description: string | null;
  category: { id: string; name: string; slug: string };
  images: ProductImage[];
  variants: ProductVariantPublic[];
}

export type ProductSort =
  | "newest"
  | "price_asc"
  | "price_desc"
  | "best_selling"
  | "rating";

export interface StorePublic {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  productCount: number;
  followerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Address {
  id: string;
  recipientName: string;
  phone: string;
  province: string;
  district: string;
  ward: string;
  street: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  variantName: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  stock: number;
  available: boolean;
}

export interface CartGroup {
  store: { id: string; name: string; slug: string };
  items: CartItem[];
}

export interface Cart {
  itemCount: number;
  subtotal: number;
  groups: CartGroup[];
}

export interface OrderPreviewItem {
  cartItemId: string;
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderPreviewGroup {
  store: { id: string; name: string; slug: string };
  items: OrderPreviewItem[];
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  /** Khách trả cho phần đơn, đã trừ giảm giá. */
  total: number;
  shopVoucher: AppliedVoucher | null;
}

export interface OrderPreview {
  groups: OrderPreviewGroup[];
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  total: number;
  platformVoucher: AppliedVoucher | null;
}

export interface OrderSummary {
  id: string;
  code: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  total: number;
  sellerOrderCount: number;
  latestPaymentStatus: PaymentStatus | null;
  paymentExpiresAt: string | null;
  createdAt: string;
}

export interface OrderDetailItem {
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
  reviewed: boolean;
}

export interface OrderDetailSellerOrder {
  id: string;
  code: string;
  status: SellerOrderStatus;
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  total: number;
  cancelReason: string | null;
  confirmedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  store: { id: string; name: string; slug: string };
  items: OrderDetailItem[];
}

export interface OrderDetail {
  id: string;
  code: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  shipping: {
    name: string;
    phone: string;
    address: string;
  };
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  total: number;
  vouchers: OrderVoucher[];
  note: string | null;
  payment: {
    id: string;
    status: PaymentStatus;
    expiresAt: string | null;
  } | null;
  /** null khi đơn không có khoản nào phải hoàn. */
  refund: { pendingAmount: number; refundedAmount: number } | null;
  sellerOrders: OrderDetailSellerOrder[];
  createdAt: string;
}

export interface CreateOrderResult {
  order: OrderDetail;
  paymentUrl: string | null;
}

export interface PaymentDto {
  id: string;
  orderId: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  providerTxnId: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface RetryPaymentResult {
  payment: PaymentDto;
  paymentUrl: string | null;
}

export interface VnpayReturnResult {
  orderId: string;
  orderCode: string;
  success: boolean;
  /** Lý do thất bại theo mã lỗi VNPay; null khi thành công. */
  message: string | null;
}

export interface ReviewItem {
  id: string;
  rating: number;
  comment: string | null;
  user: {
    fullName: string;
    avatarUrl: string | null;
  };
  variantName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewSummary {
  ratingAvg: number;
  ratingCount: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface MyReviewItem {
  id: string;
  orderItemId: string;
  product: {
    id: string;
    name: string;
    slug: string;
    thumbnailUrl: string | null;
  };
  variantName: string;
  rating: number;
  comment: string | null;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}
