import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Thanh hành động dính ở cạnh dưới màn hình trên mobile, để nút chính (đặt hàng, thanh
 * toán) luôn trong tầm ngón tay. Đặt làm phần tử cuối của trang: thanh dùng `sticky` nên
 * khi cuộn hết trang nó nằm trên footer thay vì che footer.
 */
export function MobileActionBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}
