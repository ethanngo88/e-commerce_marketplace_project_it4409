import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "success" | "warning" | "danger" | "info";

const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  warning: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  danger: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  info: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
};

const STATUS_META: Record<string, { label: string; tone: Tone }> = {
  // User
  ACTIVE: { label: "Hoạt động", tone: "success" },
  BANNED: { label: "Đã khóa / Cấm", tone: "danger" },
  // Seller
  PENDING: { label: "Chờ duyệt", tone: "warning" },
  APPROVED: { label: "Đã duyệt", tone: "success" },
  REJECTED: { label: "Từ chối", tone: "danger" },
  SUSPENDED: { label: "Tạm ngưng", tone: "danger" },
  // Product
  DRAFT: { label: "Bản nháp", tone: "neutral" },
  HIDDEN: { label: "Đang ẩn", tone: "warning" },
  // Order / SellerOrder
  PENDING_PAYMENT: { label: "Chờ thanh toán", tone: "warning" },
  PROCESSING: { label: "Đang xử lý", tone: "info" },
  CONFIRMED: { label: "Đã xác nhận", tone: "info" },
  SHIPPING: { label: "Đang giao", tone: "info" },
  DELIVERED: { label: "Đã giao", tone: "success" },
  COMPLETED: { label: "Hoàn tất", tone: "success" },
  CANCELLED: { label: "Đã hủy", tone: "danger" },
  // Payment
  PAID: { label: "Đã thanh toán", tone: "success" },
  FAILED: { label: "Thất bại", tone: "danger" },
  EXPIRED: { label: "Hết hạn", tone: "neutral" },
  REFUND_PENDING: { label: "Chờ hoàn tiền", tone: "warning" },
  REFUNDED: { label: "Đã hoàn tiền", tone: "info" },
  // Voucher (EXPIRED dùng chung nhãn "Hết hạn" ở trên)
  UPCOMING: { label: "Sắp diễn ra", tone: "info" },
  ONGOING: { label: "Đang diễn ra", tone: "success" },
  USED_UP: { label: "Hết lượt", tone: "warning" },
  DISABLED: { label: "Đã tắt", tone: "neutral" },
};

/** Cùng một mã trạng thái nhưng mỗi loại đối tượng gọi một tên khác. */
export type StatusKind = "user" | "product" | "package" | "payment";

const KIND_LABELS: Record<StatusKind, Record<string, string>> = {
  user: { BANNED: "Đã khóa" },
  product: { ACTIVE: "Đang bán", BANNED: "Bị cấm bán" },
  package: { PENDING: "Chờ xác nhận" },
  payment: { PENDING: "Chưa thanh toán" },
};

export interface StatusBadgeProps {
  status: string;
  /** Bỏ trống khi mã trạng thái chỉ có một nghĩa (đơn hàng, người bán, voucher). */
  kind?: StatusKind;
  label?: string;
  className?: string;
}

/** Badge trạng thái dùng chung cho Admin Dashboard (T-28) và Seller Center (T-27). */
export function StatusBadge({
  status,
  kind,
  label,
  className,
}: StatusBadgeProps) {
  const meta = STATUS_META[status] ?? { label: status, tone: "neutral" as Tone };
  return (
    <Badge
      variant="outline"
      className={cn("font-medium", TONE_CLASS[meta.tone], className)}
    >
      {label ?? (kind && KIND_LABELS[kind][status]) ?? meta.label}
    </Badge>
  );
}
