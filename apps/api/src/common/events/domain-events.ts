/**
 * Danh sách tên domain event và payload dùng chung giữa các module backend
 * (docs/03_System_Architecture.md mục 4 & docs/05_API_Documentation.md mục 13).
 *
 * Quy ước:
 * - Module phát event luôn phát SAU KHI Prisma transaction đã commit.
 * - Module lắng nghe (ví dụ Notifications) phải bắt lỗi nội bộ để không làm
 *   hỏng nghiệp vụ chính.
 */
export const DomainEvent = {
  SELLER_APPROVED: 'seller.approved',
  SELLER_REJECTED: 'seller.rejected',
  ORDER_CREATED: 'order.created',
  SELLER_ORDER_STATUS_CHANGED: 'seller-order.status-changed',
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
  PAYMENT_EXPIRED: 'payment.expired',
  PAYMENT_REFUNDED: 'payment.refunded',
  REVIEW_CREATED: 'review.created',
  REVIEW_UPDATED: 'review.updated',
  PRODUCT_PUBLISHED: 'product.published',
} as const;

export type DomainEventName = (typeof DomainEvent)[keyof typeof DomainEvent];

/** Giá trị `notifications.type` theo docs/05_API_Documentation.md mục 13. */
export const NotificationType = {
  SELLER_APPROVED: 'SELLER_APPROVED',
  SELLER_REJECTED: 'SELLER_REJECTED',
  ORDER_NEW: 'ORDER_NEW',
  ORDER_STATUS_CHANGED: 'ORDER_STATUS_CHANGED',
  PAYMENT_SUCCEEDED: 'PAYMENT_SUCCEEDED',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  PAYMENT_REFUNDED: 'PAYMENT_REFUNDED',
  STORE_NEW_PRODUCT: 'STORE_NEW_PRODUCT',
  SYSTEM_ANNOUNCEMENT: 'SYSTEM_ANNOUNCEMENT',
} as const;

export type NotificationTypeValue =
  (typeof NotificationType)[keyof typeof NotificationType];

export interface SellerApprovedEvent {
  sellerId: string;
  userId: string;
}

export interface SellerRejectedEvent {
  sellerId: string;
  userId: string;
  reason?: string | null;
}

export interface OrderCreatedSellerOrderItem {
  sellerOrderId: string;
  code: string;
  storeId: string;
  sellerUserId: string;
  total: number;
}

export interface OrderCreatedEvent {
  orderId: string;
  orderCode: string;
  customerId: string;
  sellerOrders: OrderCreatedSellerOrderItem[];
}

export interface SellerOrderStatusChangedEvent {
  orderId: string;
  sellerOrderId: string;
  sellerOrderCode: string;
  customerId: string;
  storeName?: string;
  status: string;
  reason?: string | null;
}

export interface PaymentSucceededEvent {
  paymentId: string;
  orderId: string;
  orderCode: string;
  customerId: string;
  amount: number;
}

export interface PaymentFailedEvent {
  paymentId: string;
  orderId: string;
  orderCode: string;
  customerId: string;
  reason?: string | null;
  /**
   * Tiền đã bị trừ nhưng đơn đã kết thúc nên khoản này chờ hoàn (doc 04 mục 5.3).
   * Khi đó khách không thể "thanh toán lại", thông báo phải nói về việc hoàn tiền.
   */
  refundPending?: boolean;
}

export interface PaymentExpiredEvent {
  paymentId: string;
  orderId: string;
  orderCode: string;
  customerId: string;
}

/** Đã hoàn một khoản cho khách; đơn nhiều shop có thể hoàn nhiều lần. */
export interface PaymentRefundedEvent {
  paymentId: string;
  orderId: string;
  orderCode: string;
  customerId: string;
  /** Số tiền của lần hoàn này (VND). */
  amount: number;
  /** true: hoàn về thẻ/tài khoản qua VNPay; false: Admin hoàn thủ công. */
  viaVnpay: boolean;
}

export interface ReviewChangedEvent {
  reviewId: string;
  productId: string;
}

/**
 * Sản phẩm được đăng bán (ACTIVE) lần đầu. Ẩn rồi đăng bán lại không phát event này,
 * nên người theo dõi shop chỉ nhận một thông báo cho mỗi sản phẩm.
 */
export interface ProductPublishedEvent {
  productId: string;
  productName: string;
  productSlug: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
}
