/**
 * IP của người truy cập, lấy từ header do nền tảng đặt.
 *
 * - Mặc định: phần tử cuối của `X-Forwarded-For`, do reverse proxy gần nhất ghi; các phần
 *   tử trước do trình duyệt tự gửi được.
 * - `VISITOR_IP_HEADER`: header khác do nền tảng bảo đảm. Trên Render là
 *   `cf-connecting-ip`: Cloudflare luôn ghi đè header này, còn `X-Forwarded-For` ở đó có
 *   thêm IP của các tầng trung gian.
 */
export function visitorIp(headers: Headers): string | null {
  const custom = process.env.VISITOR_IP_HEADER;
  const ip = custom
    ? headers.get(custom)
    : headers.get("x-forwarded-for")?.split(",").at(-1);
  return ip?.trim() || null;
}

/**
 * Header chuyển IP đó sang API, để API giới hạn tần suất theo từng khách thay vì tính
 * chung cho máy chủ web.
 *
 * - Có `PROXY_SHARED_SECRET` (web và API là hai dịch vụ công khai riêng): gửi kèm khóa,
 *   API chỉ tin khi khóa đúng (docs/09 mục 6.6).
 * - Không có: gửi `X-Forwarded-For`, API tin khi `TRUST_PROXY_HOPS` ≥ 1 (docs/09 mục 6.2).
 */
export function visitorIpHeaders(headers: Headers): Record<string, string> {
  const ip = visitorIp(headers);
  if (!ip) {
    return {};
  }
  const secret = process.env.PROXY_SHARED_SECRET;
  return secret
    ? { "X-Visitor-IP": ip, "X-Proxy-Secret": secret }
    : { "X-Forwarded-For": ip };
}
