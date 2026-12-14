"use client";

import "./globals.css";

/**
 * Lỗi xảy ra ở chính root layout: Next.js thay thế toàn bộ cây React nên component
 * này phải tự render `<html>` và `<body>`, và không dùng được font hay provider của
 * root layout.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="vi">
      <body className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground antialiased">
        <div className="w-full max-w-md space-y-4 rounded-xl border bg-card p-6 text-center">
          <h1 className="text-xl font-bold tracking-tight">
            Không tải được trang
          </h1>
          <p className="text-sm text-muted-foreground">
            Hệ thống gặp lỗi ngoài dự kiến. Vui lòng tải lại trang; nếu vẫn lỗi,
            hãy thử lại sau ít phút.
          </p>
          {error.digest ? (
            <p className="text-xs text-muted-foreground">
              Mã lỗi: <code className="font-mono">{error.digest}</code>
            </p>
          ) : null}
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tải lại trang
          </button>
        </div>
      </body>
    </html>
  );
}
