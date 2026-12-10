"use client";

import Image from "next/image";
import { Package } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface SafeImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  sizes?: string;
}

/**
 * Hiển thị ảnh sản phẩm/store với fallback an toàn khi thiếu ảnh hoặc URL lỗi.
 * Dùng `unoptimized` để tương thích cả seed `placehold.co` lẫn `res.cloudinary.com`.
 */
export function SafeImage({ src, alt, className }: SafeImageProps) {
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
      onError={() => setErroredSrc(src)}
      className={cn("object-cover", className)}
    />
  );
}
