"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

/** Chữ cái đầu của từ đầu và từ cuối trong họ tên, ví dụ "Trần Thị Bình" → "TB". */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1][0] ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}

interface UserAvatarProps {
  src: string | null | undefined;
  name: string | null | undefined;
  /** Đường kính tính bằng pixel. */
  size?: number;
  className?: string;
}

/**
 * Ảnh đại diện tròn của người dùng. Không có ảnh, hoặc ảnh lỗi, thì hiện chữ cái đầu
 * của họ tên. `unoptimized` giống `SafeImage`: ảnh đã được Cloudinary cắt sẵn 400x400.
 */
export function UserAvatar({ src, name, size = 32, className }: UserAvatarProps) {
  const [erroredSrc, setErroredSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && erroredSrc !== src;

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary select-none",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
      data-testid="user-avatar"
    >
      {showImage ? (
        <Image
          src={src as string}
          alt={name ? `Ảnh đại diện của ${name}` : "Ảnh đại diện"}
          fill
          sizes={`${size}px`}
          unoptimized
          className="object-cover"
          onError={() => setErroredSrc(src ?? null)}
        />
      ) : (
        <span aria-hidden="true">{initialsOf(name)}</span>
      )}
    </span>
  );
}
