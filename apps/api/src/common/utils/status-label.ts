/** Tên tiếng Việt của trạng thái đơn và kiện hàng, dùng trong thông báo lỗi cho người dùng. */
const STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: 'Chờ thanh toán',
  PROCESSING: 'Đang xử lý',
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  SHIPPING: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
};

export function statusLabel(status: string): string {
  return `"${STATUS_LABELS[status] ?? status}"`;
}
