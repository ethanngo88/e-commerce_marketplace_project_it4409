import type { NotificationItem } from "@/types/admin";
import { getSafeRedirect } from "@/lib/safe-redirect";

/**
 * Trang mở ra khi bấm vào một thông báo, hoặc `null` nếu thông báo chỉ để đọc.
 * - "Shop đang theo dõi có sản phẩm mới": mở trang sản phẩm.
 * - Thông báo hệ thống của Admin: mở đường dẫn nội bộ kèm theo (nếu có). Đường dẫn
 *   được kiểm tra lại ở đây, không tin dữ liệu từ server, để thông báo không thể
 *   đưa người dùng sang website khác.
 */
export function notificationHref(
  item: Pick<NotificationItem, "type" | "data">,
): string | null {
  if (item.type === "STORE_NEW_PRODUCT") {
    const slug = item.data?.productSlug;
    return typeof slug === "string" && slug
      ? `/products/${encodeURIComponent(slug)}`
      : null;
  }
  if (item.type === "SYSTEM_ANNOUNCEMENT") {
    const link = item.data?.link;
    return typeof link === "string" ? getSafeRedirect(link, "") || null : null;
  }
  return null;
}
