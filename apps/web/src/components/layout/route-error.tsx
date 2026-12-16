"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface RouteErrorProps {
  /** Lỗi do error boundary của Next.js truyền vào. */
  error: Error & { digest?: string };
  /** Render lại segment bị lỗi. */
  reset: () => void;
  /** Mô tả khu vực gặp lỗi, ví dụ "Kênh người bán". */
  area?: string;
  /** Liên kết an toàn để người dùng thoát khỏi trang lỗi. */
  homeHref?: string;
  homeLabel?: string;
}

/**
 * Giao diện lỗi dùng chung cho các `error.tsx`. Thông báo bằng tiếng Việt theo
 * NFR-09; không hiển thị `error.message` vì thông điệp gốc có thể là tiếng Anh
 * hoặc lộ chi tiết nội bộ, chỉ hiện `digest` để đối chiếu log khi cần hỗ trợ.
 */
export function RouteError({
  error,
  reset,
  area,
  homeHref = "/",
  homeLabel = "Về trang chủ",
}: RouteErrorProps) {
  return (
    <div className="flex flex-1 items-center justify-center py-10">
      <Card className="w-full max-w-md" data-testid="route-error">
        <CardContent className="space-y-4 text-center">
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">
              Đã có lỗi xảy ra
            </h1>
            <p className="text-sm text-muted-foreground">
              {area ? `${area} tạm thời không tải được. ` : ""}
              Vui lòng thử lại; nếu vẫn lỗi, hãy quay lại sau ít phút.
            </p>
          </div>

          {error.digest ? (
            <p className="text-xs text-muted-foreground">
              Mã lỗi: <code className="font-mono">{error.digest}</code>
            </p>
          ) : null}

          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={reset} data-testid="route-error-retry">
              <RefreshCw className="size-4" />
              Thử lại
            </Button>
            <Button asChild variant="outline">
              <Link href={homeHref}>{homeLabel}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
