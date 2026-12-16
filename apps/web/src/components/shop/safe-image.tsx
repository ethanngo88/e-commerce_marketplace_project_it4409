"use client";

import Image from "next/image";
import { Package } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface SafeImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  /**
   * Ảnh nằm trong khung nhìn đầu tiên (ảnh chính của trang chi tiết, hàng sản phẩm
   * đầu trang chủ): Next.js preload ảnh để cải thiện LCP (NFR-02).
   */
  priority?: boolean;
}

/**
 * Hiển thị ảnh sản phẩm/store với fallback an toàn khi thiếu ảnh hoặc URL lỗi.
 * Dùng `unoptimized` để tương thích cả ảnh seed (`images.unsplash.com`, đã cắt
 * 800x800 sẵn qua tham số URL) lẫn `res.cloudinary.com`:
 * bộ tối ưu ảnh của Next.js cần `sharp` trong image production, chưa cài ở T-08.
 */
export function SafeImage({ src, alt, className, priority }: SafeImageProps) {
  const [erroredSrc, setErroredSrc] = useState<string | null>(null);
  const errored = Boolean(src) && erroredSrc === src;

  if (!src || errored) {
    return (
      <div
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
      unoptimized
      priority={priority}
      onError={() => setErroredSrc(src)}
      className={cn("object-cover", className)}
    />
  );
}
