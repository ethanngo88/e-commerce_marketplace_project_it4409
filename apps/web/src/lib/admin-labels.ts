import type { AnnouncementAudience, BannerTheme } from "@/types/admin";

/** Nhãn tiếng Việt cho mã thao tác trong nhật ký (khớp `AuditAction` của API). */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  USER_STATUS_UPDATED: "Khóa/mở khóa tài khoản",
  SELLER_STATUS_UPDATED: "Duyệt/đổi trạng thái người bán",
  PRODUCT_STATUS_UPDATED: "Cấm/gỡ cấm sản phẩm",
  REVIEW_VISIBILITY_UPDATED: "Ẩn/hiện đánh giá",
  SELLER_ORDER_CANCELLED: "Hủy kiện hàng",
  SELLER_ORDER_COMPLETED: "Hoàn tất kiện hàng",
  PAYMENT_REFUNDED: "Xác nhận hoàn tiền thủ công",
  PAYMENT_REFUND_REQUESTED: "Gửi yêu cầu hoàn tiền VNPay",
  PAYMENT_REFUND_RESOLVED: "Kết luận yêu cầu hoàn tiền",
  CATEGORY_CREATED: "Tạo danh mục",
  CATEGORY_UPDATED: "Sửa danh mục",
  CATEGORY_DELETED: "Xóa danh mục",
  VOUCHER_CREATED: "Tạo mã giảm giá",
  VOUCHER_UPDATED: "Sửa mã giảm giá",
  VOUCHER_DELETED: "Xóa mã giảm giá",
  BANNER_CREATED: "Tạo banner",
  BANNER_UPDATED: "Sửa banner",
  BANNER_DELETED: "Xóa banner",
  BANNER_REORDERED: "Xếp lại banner",
  BANNER_IMAGE_UPDATED: "Đổi ảnh banner",
  BANNER_IMAGE_REMOVED: "Gỡ ảnh banner",
  ANNOUNCEMENT_SENT: "Gửi thông báo hệ thống",
  REPORT_EXPORTED: "Xuất báo cáo CSV",
};

export const AUDIT_TARGET_LABEL: Record<string, string> = {
  USER: "Người dùng",
  SELLER: "Người bán",
  PRODUCT: "Sản phẩm",
  REVIEW: "Đánh giá",
  SELLER_ORDER: "Kiện hàng",
  PAYMENT: "Thanh toán",
  CATEGORY: "Danh mục",
  VOUCHER: "Mã giảm giá",
  BANNER: "Banner",
  ANNOUNCEMENT: "Thông báo",
  REPORT: "Báo cáo",
};

export const AUDIENCE_LABEL: Record<AnnouncementAudience, string> = {
  ALL: "Mọi người dùng",
  CUSTOMERS: "Khách hàng (chưa bán hàng)",
  SELLERS: "Người bán đã duyệt",
};

export const BANNER_THEME_LABEL: Record<BannerTheme, string> = {
  TECH: "Công nghệ (xám đen)",
  FASHION: "Thời trang (hồng)",
  BOOKS: "Sách (cam nâu)",
  SELLER: "Người bán (xanh lục)",
  PROMO: "Khuyến mãi (tím)",
};

export const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

export const TEXTAREA_CLASS =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
