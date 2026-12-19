import { headers } from "next/headers";

/**
 * Header chuyển IP của người truy cập sang API khi Server Component gọi API thay họ.
 *
 * Không có header này, API thấy mọi trang render trên server đến từ cùng một IP (máy
 * chủ web), nên giới hạn 100 request/phút/IP bị tính chung cho tất cả khách: quá 100
 * lượt xem sản phẩm mỗi phút là trang báo lỗi. API chỉ tin header khi
 * `TRUST_PROXY_HOPS` ≥ 1 (doc 09 mục 6.2).
 *
 * Lấy phần tử cuối vì đó là IP do reverse proxy gần nhất ghi; các phần tử trước do
 * trình duyệt tự gửi được. Chỉ dùng cho request không cache, vì header nằm trong khóa
 * cache của `fetch`.
 */
export async function visitorHeaders(): Promise<Record<string, string>> {
  const forwardedFor = (await headers()).get("x-forwarded-for");
  const ip = forwardedFor?.split(",").at(-1)?.trim();
  return ip ? { "X-Forwarded-For": ip } : {};
}
