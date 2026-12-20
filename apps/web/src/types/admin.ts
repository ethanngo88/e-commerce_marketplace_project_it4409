/**
 * Kiểu dữ liệu TypeScript khớp hợp đồng API của Auth (T-10), Categories (T-13),
 * Notifications (T-21) và Admin (T-22) trong docs/05_API_Documentation.md.
 */

import type { OrderVoucher } from "@/types/voucher";

export type Role = "CUSTOMER" | "SELLER" | "ADMIN";
export type UserStatus = "ACTIVE" | "BANNED";
export type SellerStatus = "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
export type ProductStatus = "DRAFT" | "ACTIVE" | "HIDDEN" | "BANNED";
export type OrderStatus = "PENDING_PAYMENT" | "PROCESSING" | "COMPLETED" | "CANCELLED";
export type SellerOrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "SHIPPING"
  | "DELIVERED"
  | "COMPLETED"
  | "CANCELLED";
export type PaymentMethod = "COD" | "VNPAY";
export type PaymentStatus =
  | "PENDING"
  | "PAID"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED"
  | "REFUND_PENDING"
  | "REFUNDED";

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  roles: Role[];
  sellerStatus: SellerStatus | null;
}

export interface LoginResponse {
  accessToken: string;
  user: AuthUserProfile;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  status: UserStatus;
  roles: Role[];
  sellerStatus: SellerStatus | null;
  createdAt: string;
}

export interface AdminSellerItem {
  id: string;
  userId: string;
  businessName: string;
  phone: string;
  taxCode: string | null;
  status: SellerStatus;
  rejectionReason: string | null;
  approvedAt: string | null;
  createdAt: string;
  store: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  } | null;
  user: {
    id: string;
    email: string;
    fullName: string;
    status: UserStatus;
  };
}

export interface AdminCategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
  children?: AdminCategoryNode[];
}

export interface AdminProductItem {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  minPrice: number;
  ratingAvg: number;
  ratingCount: number;
  soldCount: number;
  thumbnail: string | null;
  store: { id: string; name: string; slug: string };
  category: { id: string; name: string; slug: string };
  createdAt: string;
}

export interface AdminReviewItem {
  id: string;
  rating: number;
  comment: string | null;
  isHidden: boolean;
  product: { id: string; name: string; slug: string };
  user: { id: string; email: string; fullName: string };
  createdAt: string;
}

export interface AdminOrderSummary {
  id: string;
  code: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  shippingFee: number;
  shopDiscount: number;
  platformDiscount: number;
  total: number;
  customer: { id: string; email: string; fullName: string };
  sellerOrderCount: number;
  latestPaymentStatus: PaymentStatus | null;
  createdAt: string;
}

export interface AdminSellerOrderItem {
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
}

export interface AdminSellerOrder {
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
  items: AdminSellerOrderItem[];
}

export interface AdminRefund {
  id: string;
  method: "VNPAY" | "MANUAL";
  amount: number;
  /** PENDING: đã gửi sang VNPay nhưng chưa rõ kết quả. */
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  providerTxnId: string | null;
  message: string | null;
  note: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AdminPaymentItem {
  id: string;
  orderId: string;
  orderCode: string;
  method: PaymentMethod;
  amount: number;
  /** Tổng phải trả lại khách, kể cả phần đã hoàn. */
  refundableAmount: number;
  refundedAmount: number;
  /** Còn phải hoàn. */
  outstandingAmount: number;
  /** Các lần hoàn tiền, mới nhất trước. */
  refunds: AdminRefund[];
  status: PaymentStatus;
  providerTxnId: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminOrderDetail extends AdminOrderSummary {
  vouchers: OrderVoucher[];
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  note: string | null;
  sellerOrders: AdminSellerOrder[];
  payments: AdminPaymentItem[];
}

export interface AdminStatsOverview {
  userCount: number;
  sellerCount: number;
  pendingSellerCount: number;
  productCount: number;
  orderCount: number;
  revenue: number;
}

export interface DailyRevenuePoint {
  date: string;
  revenue: number;
  orderCount: number;
}

export interface AdminTopStore {
  storeId: string;
  name: string;
  revenue: number;
  orderCount: number;
}

// ---------------------------------------------------------------------------
// Công cụ quản trị: nhật ký thao tác, thông báo hệ thống, banner
// ---------------------------------------------------------------------------

export interface AuditLogItem {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
  admin: { id: string; fullName: string; email: string };
  createdAt: string;
}

export type AnnouncementAudience = "ALL" | "CUSTOMERS" | "SELLERS";

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  link: string | null;
  recipientCount: number;
  admin: { id: string; fullName: string };
  createdAt: string;
}

export type BannerTheme = "TECH" | "FASHION" | "BOOKS" | "SELLER" | "PROMO";

export interface PublicBanner {
  id: string;
  eyebrow: string | null;
  title: string;
  description: string | null;
  ctaLabel: string;
  linkUrl: string;
  theme: BannerTheme;
  imageUrl: string | null;
}

export interface AdminBanner extends PublicBanner {
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}
