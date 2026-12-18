import type { NotificationItem } from "@/types/admin";

/**
 * Trang mở ra khi bấm vào một thông báo, hoặc `null` nếu thông báo chỉ để đọc.
 * Hiện chỉ thông báo "shop đang theo dõi có sản phẩm mới" có đường dẫn.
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
  return null;
}
