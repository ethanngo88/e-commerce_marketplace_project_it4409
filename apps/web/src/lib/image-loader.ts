import type { ImageLoaderProps } from "next/image";

/** Phần đường dẫn ngay sau nó là nơi Cloudinary nhận tham số biến đổi ảnh. */
const CLOUDINARY_UPLOAD = "/image/upload/";

/** CDN của ảnh này tự cắt nhỏ và nén lại được theo URL hay không. */
export function canResize(src: string): boolean {
  return (
    src.startsWith("https://images.unsplash.com/") ||
    (src.startsWith("https://res.cloudinary.com/") && src.includes(CLOUDINARY_UPLOAD))
  );
}

/**
 * Xin CDN đúng kích thước đang hiển thị thay vì tải ảnh gốc 800x800 cho một ô 170px
 * (NFR-02). CDN làm việc cắt ảnh nên máy chủ web không tốn CPU. `auto=format`/`f_auto`
 * trả AVIF hoặc WebP khi trình duyệt hỗ trợ.
 */
export function cdnImageLoader({ src, width, quality = 75 }: ImageLoaderProps): string {
  if (src.startsWith("https://res.cloudinary.com/")) {
    return src.replace(
      CLOUDINARY_UPLOAD,
      `${CLOUDINARY_UPLOAD}f_auto,q_auto,c_limit,w_${width}/`,
    );
  }

  const url = new URL(src);
  const originalWidth = Number(url.searchParams.get("w"));
  const originalHeight = Number(url.searchParams.get("h"));
  if (originalWidth > 0 && originalHeight > 0) {
    // Ảnh seed có sẵn khung cắt w x h: giữ nguyên tỉ lệ khung đó.
    url.searchParams.set("h", String(Math.round((width * originalHeight) / originalWidth)));
  }
  url.searchParams.set("w", String(width));
  url.searchParams.set("q", String(quality));
  url.searchParams.set("auto", "format");
  return url.toString();
}
