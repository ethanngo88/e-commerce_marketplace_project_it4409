import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Nơi lưu ảnh: Cloudinary (T-14), Unsplash của seed data, placehold.co của seed cũ. */
const IMAGE_HOSTS = [
  "https://res.cloudinary.com",
  "https://images.unsplash.com",
  "https://placehold.co",
];

/** Origin của API mà trình duyệt gọi (biến build-time, giống `lib/api.ts`). */
function apiOrigin(): string {
  const url = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

/**
 * Content Security Policy (doc 19 mục 5). Script chỉ được tải từ chính website:
 * nếu có chỗ chèn được HTML, kẻ tấn công cũng không nạp được script từ site khác,
 * không gửi dữ liệu ra ngoài bằng fetch (`connect-src`), không đổi `<base>` hay
 * đích của form. Next.js cần script inline nên vẫn phải có `'unsafe-inline'`
 * (nonce buộc mọi trang render động). Bản dev cần thêm `eval` và WebSocket cho HMR.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${IMAGE_HOSTS.join(" ")}`,
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin()}${isDev ? " ws: wss:" : ""}`.trim(),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Header bảo mật cho mọi trang (T-32, doc 08 mục 6). API đã có Helmet.
 * - CSP ở trên; chặn nhúng trang vào iframe của site khác (clickjacking, nhất là Admin).
 * - Không cho trình duyệt đoán sai kiểu nội dung.
 * - Không gửi đường dẫn đầy đủ (có thể chứa mã đơn hàng) sang site khác.
 * - Trang mở từ site khác không giữ được tham chiếu `window.opener` tới trang này.
 * - HSTS: trình duyệt bỏ qua header này khi trang chạy qua HTTP (máy local).
 */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev
    ? []
    : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  // Xuất gói standalone để Dockerfile chạy image gọn nhẹ bằng `node server.js` (T-08).
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  images: {
    // Ảnh sản phẩm: Cloudinary (T-14), ảnh Unsplash của seed data, và ảnh giữ chỗ
    // placehold.co mà database seed từ bản cũ có thể vẫn còn.
    remotePatterns: IMAGE_HOSTS.map((origin) => ({
      protocol: "https" as const,
      hostname: new URL(origin).hostname,
    })),
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
