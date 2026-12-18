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

export interface AdminPaymentItem {
  id: string;
  orderId: string;
  orderCode: string;
  method: PaymentMethod;
  amount: number;
  /** Tổng tiền các kiện hàng đã hủy của đơn, tối đa bằng `amount`. */
  refundableAmount: number;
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
