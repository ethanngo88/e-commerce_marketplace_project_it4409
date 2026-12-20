/**
 * Các hàm định dạng tiền tệ và ngày giờ tiếng Việt dùng chung cho dashboard.
 */

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")}₫`;
}

export function formatNumber(value: number): string {
  return value.toLocaleString("vi-VN");
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Ngày `YYYY-MM-DD` theo giờ Việt Nam, cách hôm nay `days` ngày. Backend chia ngày của
 * thống kê và báo cáo theo cùng múi giờ này.
 */
export function isoDaysAgo(days: number): string {
  return new Date(Date.now() + VN_OFFSET_MS - days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function isoToday(): string {
  return isoDaysAgo(0);
}
