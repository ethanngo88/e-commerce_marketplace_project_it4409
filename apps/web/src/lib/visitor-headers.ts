import { headers } from "next/headers";
import { visitorIpHeaders } from "@/lib/visitor-ip";

/**
 * Header chuyển IP của người truy cập sang API khi Server Component gọi API thay họ.
 *
 * Không có header này, API thấy mọi trang render trên server đến từ cùng một IP (máy
 * chủ web), nên giới hạn 100 request/phút/IP bị tính chung cho tất cả khách: quá 100
 * lượt xem sản phẩm mỗi phút là trang báo lỗi.
 *
 * Chỉ dùng cho request không cache, vì header nằm trong khóa cache của `fetch`.
 */
export async function visitorHeaders(): Promise<Record<string, string>> {
  return visitorIpHeaders(await headers());
}
