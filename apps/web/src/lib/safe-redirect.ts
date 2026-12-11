/** Gốc giả để phân tích đường dẫn tương đối; chỉ dùng để so origin. */
const SAME_ORIGIN_BASE = "http://same-origin.invalid";

/**
 * Trả về đường dẫn an toàn để chuyển tới sau khi đăng nhập hoặc đăng ký (tham số
 * `?redirect=`), hoặc `fallback` nếu đường dẫn có thể dẫn ra website khác.
 *
 * Không chỉ so chuỗi bắt đầu bằng `/`: trình duyệt bỏ ký tự tab và xuống dòng khi
 * phân tích URL, và coi `\` như `/`. Vì vậy `/%09/evil.com` (sau khi giải mã là
 * `/<tab>/evil.com`) hay `/\evil.com` thành `//evil.com`, tức là sang website khác.
 * Hàm từ chối mọi ký tự điều khiển, rồi phân tích bằng `URL` và chỉ nhận kết quả
 * cùng origin.
 */
export function getSafeRedirect(raw: string | null, fallback = "/"): string {
  if (!raw) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(raw)) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return fallback;
  }

  try {
    const url = new URL(raw, SAME_ORIGIN_BASE);
    if (url.origin !== SAME_ORIGIN_BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
