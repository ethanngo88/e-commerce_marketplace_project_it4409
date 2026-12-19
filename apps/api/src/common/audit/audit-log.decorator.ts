import { SetMetadata } from '@nestjs/common';

export const AUDIT_LOG_KEY = 'admin:audit-log';

/** Mã thao tác ghi vào cột `admin_audit_logs.action`. */
export const AuditAction = {
  USER_STATUS_UPDATED: 'USER_STATUS_UPDATED',
  SELLER_STATUS_UPDATED: 'SELLER_STATUS_UPDATED',
  PRODUCT_STATUS_UPDATED: 'PRODUCT_STATUS_UPDATED',
  REVIEW_VISIBILITY_UPDATED: 'REVIEW_VISIBILITY_UPDATED',
  SELLER_ORDER_CANCELLED: 'SELLER_ORDER_CANCELLED',
  SELLER_ORDER_COMPLETED: 'SELLER_ORDER_COMPLETED',
  PAYMENT_REFUNDED: 'PAYMENT_REFUNDED',
  PAYMENT_REFUND_REQUESTED: 'PAYMENT_REFUND_REQUESTED',
  PAYMENT_REFUND_RESOLVED: 'PAYMENT_REFUND_RESOLVED',
  CATEGORY_CREATED: 'CATEGORY_CREATED',
  CATEGORY_UPDATED: 'CATEGORY_UPDATED',
  CATEGORY_DELETED: 'CATEGORY_DELETED',
  VOUCHER_CREATED: 'VOUCHER_CREATED',
  VOUCHER_UPDATED: 'VOUCHER_UPDATED',
  VOUCHER_DELETED: 'VOUCHER_DELETED',
  BANNER_CREATED: 'BANNER_CREATED',
  BANNER_UPDATED: 'BANNER_UPDATED',
  BANNER_DELETED: 'BANNER_DELETED',
  BANNER_REORDERED: 'BANNER_REORDERED',
  BANNER_IMAGE_UPDATED: 'BANNER_IMAGE_UPDATED',
  BANNER_IMAGE_REMOVED: 'BANNER_IMAGE_REMOVED',
  ANNOUNCEMENT_SENT: 'ANNOUNCEMENT_SENT',
  REPORT_EXPORTED: 'REPORT_EXPORTED',
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

/** Loại đối tượng bị tác động, ghi vào cột `admin_audit_logs.target_type`. */
export const AuditTarget = {
  USER: 'USER',
  SELLER: 'SELLER',
  PRODUCT: 'PRODUCT',
  REVIEW: 'REVIEW',
  SELLER_ORDER: 'SELLER_ORDER',
  PAYMENT: 'PAYMENT',
  CATEGORY: 'CATEGORY',
  VOUCHER: 'VOUCHER',
  BANNER: 'BANNER',
  ANNOUNCEMENT: 'ANNOUNCEMENT',
  REPORT: 'REPORT',
} as const;

export type AuditTarget = (typeof AuditTarget)[keyof typeof AuditTarget];

export interface AuditLogOptions {
  action: AuditAction;
  targetType: AuditTarget;
  /**
   * Lấy ID đối tượng từ route param nào (mặc định `id`). Route không có param,
   * ví dụ thao tác tạo mới, lấy `id` trong kết quả trả về.
   */
  targetParam?: string;
  /** ID cố định thay cho route param, ví dụ tên báo cáo `orders`. */
  targetId?: string;
}

/**
 * Ghi nhật ký thao tác Admin sau khi handler chạy thành công
 * (`AdminAuditInterceptor`). Thao tác lỗi không được ghi.
 */
export const AuditLog = (options: AuditLogOptions) =>
  SetMetadata(AUDIT_LOG_KEY, options);
