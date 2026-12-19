"use client";

import { useMutation } from "@tanstack/react-query";
import { Loader2, MessageCircle } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useFollowStatus } from "@/components/shop/follow-store-button";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/types/social";

interface StartChatButtonProps {
  storeId: string;
  /** Có slug thì ẩn nút khi đây là cửa hàng của chính người xem. */
  storeSlug?: string;
  /** Slug sản phẩm sẽ gắn thẻ vào tin đầu tiên (mở chat từ trang sản phẩm). */
  productSlug?: string;
  /** Id đơn hàng sẽ gắn thẻ vào tin đầu tiên (mở chat từ trang đơn hàng). */
  orderId?: string;
  label?: string;
  size?: "sm" | "default";
  variant?: "default" | "outline";
  className?: string;
}

/** Mở (hoặc lấy lại) cuộc trò chuyện với cửa hàng rồi chuyển sang trang Tin nhắn. */
export function StartChatButton({
  storeId,
  storeSlug,
  productSlug,
  orderId,
  label = "Chat với shop",
  size = "sm",
  variant = "outline",
  className,
}: StartChatButtonProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, status: authStatus } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const followStatus = useFollowStatus(storeSlug ?? "");

  const startMutation = useMutation({
    mutationFn: () => api.post<Conversation>("/conversations", { storeId }),
    onSuccess: (conversation) => {
      const params = new URLSearchParams({ c: conversation.id });
      if (productSlug) params.set("product", productSlug);
      if (orderId) params.set("order", orderId);
      router.push(`/messages?${params.toString()}`);
    },
    onError: (err) => {
      setError(
        err instanceof ApiError ? err.message : "Không thể mở cuộc trò chuyện.",
      );
    },
  });

  if (storeSlug && followStatus.data?.isOwnStore) {
    return null;
  }

  function handleClick() {
    if (!isAuthenticated) {
      router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
      return;
    }
    setError(null);
    startMutation.mutate();
  }

  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={handleClick}
        disabled={authStatus === "loading" || startMutation.isPending}
        data-testid="start-chat-button"
      >
        {startMutation.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <MessageCircle className="size-4" />
        )}
        {label}
      </Button>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
