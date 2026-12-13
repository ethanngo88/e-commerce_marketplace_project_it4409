/**
 * Thông tin chung của site, dùng cho metadata SEO.
 *
 * Doc 03 mục 7 chọn Server Components cho trang chủ, listing, chi tiết sản phẩm và
 * trang store với lý do SEO, nên các trang đó cần title, description, canonical và
 * thẻ Open Graph. `NEXT_PUBLIC_SITE_URL` là URL công khai của frontend; thẻ OG,
 * canonical, `robots.txt` và `sitemap.xml` đều cần URL tuyệt đối.
 */
export const SITE_NAME = "Marketplace";

export const SITE_DESCRIPTION =
  "Sàn thương mại điện tử nhiều người bán: mua sắm từ nhiều cửa hàng, thanh toán một lần, theo dõi từng đơn theo cửa hàng.";

/** URL gốc của frontend, không có dấu `/` ở cuối. */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

/** Ghép URL tuyệt đối từ đường dẫn bắt đầu bằng `/`. */
export function absoluteUrl(path: string): string {
  return `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Khu vực riêng tư: không cho robot lập chỉ mục (doc 03 mục 7). */
export const PRIVATE_PATHS = [
  "/account",
  "/admin",
  "/cart",
  "/checkout",
  "/login",
  "/orders",
  "/register",
  "/seller",
] as const;

/**
 * Rút gọn mô tả cho thẻ `meta description` (khoảng 160 ký tự), trả về `fallback`
 * khi mô tả rỗng.
 */
export function metaDescription(
  text: string | null | undefined,
  fallback: string,
): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) {
    return fallback;
  }
  return clean.length <= 160 ? clean : `${clean.slice(0, 157).trimEnd()}…`;
}
