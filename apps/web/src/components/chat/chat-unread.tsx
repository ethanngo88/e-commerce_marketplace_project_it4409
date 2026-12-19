"use client";

import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { CHAT_UNREAD_REFRESH_MS, chatBasePath, chatKeys } from "@/lib/chat";
import type { ChatScope, ChatUnreadCount } from "@/types/social";

/** Số tin chưa đọc, polling 30 giây như chuông thông báo. */
export function useChatUnreadCount(scope: ChatScope, enabled = true) {
  return useQuery({
    queryKey: chatKeys.unread(scope),
    queryFn: ({ signal }) =>
      api.get<ChatUnreadCount>(`${chatBasePath(scope)}/unread-count`, {
        signal,
      }),
    refetchInterval: CHAT_UNREAD_REFRESH_MS,
    enabled,
  });
}

/** Nút Tin nhắn trên header khu mua sắm, kèm badge số tin chưa đọc. */
export function ChatHeaderLink() {
  const unreadQuery = useChatUnreadCount("customer");
  const count = unreadQuery.data?.messages ?? 0;
  const countLabel = count > 99 ? "99+" : String(count);
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      aria-label={count > 0 ? `Tin nhắn, ${countLabel} chưa đọc` : "Tin nhắn"}
      className="relative"
    >
      <Link href="/messages" data-testid="header-chat-link">
        <MessageCircle className="size-4" />
        {count > 0 ? (
          <span
            data-testid="header-chat-badge"
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white"
          >
            {countLabel}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}
