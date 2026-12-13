import type { MetadataRoute } from "next";
import { PRIVATE_PATHS, absoluteUrl } from "@/lib/site";

/**
 * `/robots.txt`: mở cho robot các trang công khai (trang chủ, listing, chi tiết
 * sản phẩm, trang store) và chặn khu vực cần đăng nhập.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [...PRIVATE_PATHS],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
