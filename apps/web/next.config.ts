import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Xuất gói standalone để Dockerfile chạy image gọn nhẹ bằng `node server.js` (T-08).
  output: "standalone",
  images: {
    // Ảnh sản phẩm: Cloudinary (T-14) và ảnh giữ chỗ của seed data (T-09).
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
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
