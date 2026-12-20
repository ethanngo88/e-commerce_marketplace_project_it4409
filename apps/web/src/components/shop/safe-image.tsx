"use client";

import Image from "next/image";
import { Package } from "lucide-react";
import { useState } from "react";
import { canResize, cdnImageLoader } from "@/lib/image-loader";
import { cn } from "@/lib/utils";

interface SafeImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  /**
   * Chiều rộng hiển thị theo từng cỡ màn hình, để trình duyệt chọn đúng cỡ ảnh. Mặc định
   * hợp với ảnh nhỏ trong giỏ hàng, đơn hàng, chat.
   */
  sizes?: string;
  /**
   * Ảnh nằm trong khung nhìn đầu tiên (ảnh chính của trang chi tiết, hàng sản phẩm
   * đầu trang chủ): Next.js preload ảnh để cải thiện LCP (NFR-02).
   */
  priority?: boolean;
}

/**
 * Hiển thị ảnh sản phẩm/store với fallback an toàn khi thiếu ảnh hoặc URL lỗi.
 * Ảnh từ Cloudinary và Unsplash được chính CDN cắt theo `sizes` (`cdnImageLoader`); nguồn
 * khác (ảnh giữ chỗ của seed cũ) giữ nguyên URL.
 */
export function SafeImage({
  src,
  alt,
  className,
  sizes = "80px",
  priority,
}: SafeImageProps) {
  const [erroredSrc, setErroredSrc] = useState<string | null>(null);
  const errored = Boolean(src) && erroredSrc === src;

  if (!src || errored) {
    return (
      <div
        // Giữ tên cho trình đọc màn hình: liên kết bọc ngoài thường chỉ chứa ảnh này.
        {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}
        className={cn(
          "flex h-full w-full items-center justify-center bg-muted text-muted-foreground",
          className,
        )}
      >
        <Package className="size-8 opacity-40" />
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      {...(canResize(src) ? { loader: cdnImageLoader } : { unoptimized: true })}
      priority={priority}
      onError={() => setErroredSrc(src)}
      className={cn("object-cover", className)}
    />
  );
}
