/**
 * Giải thích `vnp_ResponseCode` của giao dịch thanh toán cho khách
 * (https://sandbox.vnpaytest.vn/apis/docs/bang-ma-loi/). Viết thường chữ đầu vì được
 * ghép vào giữa câu.
 */
const PAYMENT_FAILURE_REASONS: Record<string, string> = {
  '07': 'giao dịch bị nghi ngờ bất thường, VNPay đang kiểm tra',
  '09': 'thẻ hoặc tài khoản chưa đăng ký Internet Banking',
  '10': 'xác thực thông tin thẻ hoặc tài khoản sai quá 3 lần',
  '11': 'đã hết thời gian chờ thanh toán',
  '12': 'thẻ hoặc tài khoản đang bị khóa',
  '13': 'nhập sai mật khẩu xác thực giao dịch (OTP)',
  '24': 'bạn đã hủy giao dịch',
  '51': 'tài khoản không đủ số dư',
  '65': 'tài khoản đã vượt hạn mức giao dịch trong ngày',
  '75': 'ngân hàng thanh toán đang bảo trì',
  '79': 'nhập sai mật khẩu thanh toán quá số lần quy định',
};

/** Lý do thanh toán thất bại; null khi thành công hoặc không có mã. */
export function describeVnpayFailure(
  responseCode: string | undefined,
): string | null {
  if (!responseCode || responseCode === '00') {
    return null;
  }
  return (
    PAYMENT_FAILURE_REASONS[responseCode] ?? `mã lỗi VNPay ${responseCode}`
  );
}
