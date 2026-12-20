import type { NotificationItem } from "@/types/admin";
import { getSafeRedirect } from "@/lib/safe-redirect";

export interface NotificationLink {
  href: string;
  label: string;
}

/** `id` của thẻ kiện hàng trong trang đơn hàng, để thông báo cuộn tới đúng kiện. */
export function packageAnchor(sellerOrderId: string): string {
  return `kien-${sellerOrderId}`;
}

/**
 * Trang mở ra khi bấm vào một thông báo, hoặc `null` nếu thông báo chỉ để đọc.
 * Đường dẫn được ghép ở đây từ mã trong `data`, không lấy nguyên từ server. Riêng thông
 * báo hệ thống kèm đường dẫn do Admin nhập thì được kiểm tra lại, để thông báo không thể
 * đưa người dùng sang website khác.
 */
export function notificationLink(
  item: Pick<NotificationItem, "type" | "data">,
): NotificationLink | null {
  const value = (key: string): string | null => {
    const raw = item.data?.[key];
    return typeof raw === "string" && raw ? encodeURIComponent(raw) : null;
  };
  const orderId = value("orderId");
  const sellerOrderId = value("sellerOrderId");

  switch (item.type) {
    // Người bán: mở kiện hàng trong Seller Center.
    case "ORDER_NEW":
      return sellerOrderId
        ? { href: `/seller/orders/${sellerOrderId}`, label: "Xử lý đơn hàng" }
        : null;
    case "SELLER_ORDER_UPDATED":
      return sellerOrderId
        ? { href: `/seller/orders/${sellerOrderId}`, label: "Xem đơn hàng" }
        : null;
    // Admin: mở danh sách đã lọc sẵn hồ sơ hoặc giao dịch cần xử lý.
    case "ADMIN_SELLER_PENDING": {
      const storeName = value("storeName");
      return storeName
        ? { href: `/admin/sellers?q=${storeName}`, label: "Xem hồ sơ" }
        : null;
    }
    case "ADMIN_REFUND_REQUIRED": {
      const orderCode = value("orderCode");
      return orderCode
        ? { href: `/admin/payments?q=${orderCode}`, label: "Hoàn tiền" }
        : null;
    }
    // Người mua: mở đơn hàng, cuộn tới đúng kiện nếu thông báo nói về một kiện.
    case "ORDER_STATUS_CHANGED":
    case "PAYMENT_SUCCEEDED":
    case "PAYMENT_FAILED":
    case "PAYMENT_REFUNDED":
      return orderId
        ? {
            href: `/orders/${orderId}${sellerOrderId ? `#${packageAnchor(sellerOrderId)}` : ""}`,
            label: "Xem đơn hàng",
          }
        : null;
    case "SELLER_APPROVED":
      return { href: "/seller", label: "Vào Seller Center" };
    case "SELLER_REJECTED":
      return { href: "/seller/register", label: "Sửa hồ sơ" };
    case "STORE_NEW_PRODUCT": {
      const slug = value("productSlug");
      return slug ? { href: `/products/${slug}`, label: "Xem sản phẩm" } : null;
    }
    case "SYSTEM_ANNOUNCEMENT": {
      const link = item.data?.link;
      const href = typeof link === "string" ? getSafeRedirect(link, "") : "";
      return href ? { href, label: "Xem chi tiết" } : null;
    }
    default:
      return null;
  }
}
