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
  SELLER_SUBMITTED: 'seller.submitted',
  SELLER_APPROVED: 'seller.approved',
  SELLER_REJECTED: 'seller.rejected',
  ORDER_CREATED: 'order.created',
  SELLER_ORDER_STATUS_CHANGED: 'seller-order.status-changed',
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
  PAYMENT_EXPIRED: 'payment.expired',
  PAYMENT_REFUND_REQUIRED: 'payment.refund-required',
  PAYMENT_REFUNDED: 'payment.refunded',
  PRODUCT_PUBLISHED: 'product.published',
} as const;

export type DomainEventName = (typeof DomainEvent)[keyof typeof DomainEvent];

/** Giá trị `notifications.type` theo docs/05_API_Documentation.md mục 13. */
export const NotificationType = {
  SELLER_APPROVED: 'SELLER_APPROVED',
  SELLER_REJECTED: 'SELLER_REJECTED',
  ORDER_NEW: 'ORDER_NEW',
  SELLER_ORDER_UPDATED: 'SELLER_ORDER_UPDATED',
  ORDER_STATUS_CHANGED: 'ORDER_STATUS_CHANGED',
  PAYMENT_SUCCEEDED: 'PAYMENT_SUCCEEDED',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  PAYMENT_REFUNDED: 'PAYMENT_REFUNDED',
  STORE_NEW_PRODUCT: 'STORE_NEW_PRODUCT',
  SYSTEM_ANNOUNCEMENT: 'SYSTEM_ANNOUNCEMENT',
  ADMIN_SELLER_PENDING: 'ADMIN_SELLER_PENDING',
  ADMIN_REFUND_REQUIRED: 'ADMIN_REFUND_REQUIRED',
} as const;

export type NotificationTypeValue =
  (typeof NotificationType)[keyof typeof NotificationType];

/** Có hồ sơ người bán chờ duyệt: đăng ký mới, hoặc sửa lại sau khi bị từ chối. */
export interface SellerSubmittedEvent {
  sellerId: string;
  storeName: string;
  resubmitted: boolean;
}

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
  /** Đơn trả online: người bán chỉ được báo sau khi khách trả tiền xong. */
  awaitingPayment: boolean;
  sellerOrders: OrderCreatedSellerOrderItem[];
}

export type OrderActor = 'CUSTOMER' | 'SELLER' | 'ADMIN';

export interface SellerOrderStatusChangedEvent {
  orderId: string;
  sellerOrderId: string;
  sellerOrderCode: string;
  customerId: string;
  storeName?: string;
  status: string;
  reason?: string | null;
  changedBy: OrderActor;
  /** `null` khi đơn chưa trả tiền: người bán chưa từng được báo có đơn này. */
  sellerUserId: string | null;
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

/** Đơn đã trả tiền online bị hủy một phần hoặc toàn bộ, Admin phải hoàn tiền. */
export interface PaymentRefundRequiredEvent {
  orderId: string;
  orderCode: string;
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
