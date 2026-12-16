import type { NextConfig } from "next";

/**
 * Header bảo mật cho mọi trang (T-32, doc 08 mục 6). API đã có Helmet.
 * - Chặn nhúng trang vào iframe của site khác (clickjacking, nhất là trang Admin).
 * - Không cho trình duyệt đoán sai kiểu nội dung.
 * - Không gửi đường dẫn đầy đủ (có thể chứa mã đơn hàng) sang site khác.
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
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
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "placehold.co" },
    ],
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
