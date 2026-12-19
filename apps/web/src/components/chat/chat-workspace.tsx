"use client";

import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Store } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChatThread } from "@/components/chat/chat-thread";
import { formatChatTime } from "@/components/chat/message-bubble";
import { SafeImage } from "@/components/shop/safe-image";
import { UserAvatar } from "@/components/user/user-avatar";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import {
  CHAT_LIST_REFRESH_MS,
  chatBasePath,
  chatKeys,
} from "@/lib/chat";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ChatScope, Conversation } from "@/types/social";

function lastActivityLabel(conversation: Conversation): string {
  const iso = conversation.lastMessageAt ?? conversation.createdAt;
  return `${formatDate(iso)} ${formatChatTime(iso)}`;
}

interface ChatWorkspaceProps {
  scope: ChatScope;
  className?: string;
}

/**
 * Trang Tin nhắn: danh sách cuộc trò chuyện bên trái, khung chat bên phải.
 * Màn hình hẹp chỉ hiện một bên: danh sách, hoặc cuộc đang chọn (`?c=<id>`).
 */
export function ChatWorkspace({ scope, className }: ChatWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("c");
  const pendingProductSlug = searchParams.get("product");
  const pendingOrderId = searchParams.get("order");
  const basePath = chatBasePath(scope);

  const listQuery = useQuery({
    queryKey: chatKeys.list(scope),
    queryFn: ({ signal }) =>
      api.getPage<Conversation>(basePath, {
        query: { page: 1, limit: 50 },
        signal,
      }),
    refetchInterval: CHAT_LIST_REFRESH_MS,
  });

  const conversations = listQuery.data?.data ?? [];
  const fromList = selectedId
    ? conversations.find((item) => item.id === selectedId)
    : undefined;

  // Cuộc vừa mở chưa có tin nào thì chưa nằm trong danh sách: đọc riêng theo id.
  const detailQuery = useQuery({
    queryKey: chatKeys.conversation(scope, selectedId),
    queryFn: ({ signal }) =>
      api.get<Conversation>(`${basePath}/${selectedId}`, { signal }),
    enabled: Boolean(selectedId) && listQuery.isSuccess && !fromList,
    retry: false,
  });

  const selected = fromList ?? detailQuery.data ?? null;
  const visibleConversations =
    selected && !fromList ? [selected, ...conversations] : conversations;

  function openConversation(id: string) {
    router.push(`${pathname}?c=${encodeURIComponent(id)}`);
  }

  function clearAttachment() {
    if (selectedId) {
      router.replace(`${pathname}?c=${encodeURIComponent(selectedId)}`);
    }
  }

  return (
    <div
      className={cn(
        "grid h-[calc(100dvh-12rem)] min-h-[480px] grid-cols-1 overflow-hidden rounded-xl border bg-card lg:grid-cols-[300px_1fr]",
        className,
      )}
      data-testid="chat-workspace"
    >
      <aside
        className={cn(
          "min-h-0 flex-col border-r",
          selectedId ? "hidden lg:flex" : "flex",
        )}
      >
        <div className="border-b px-4 py-3">
          <h1 className="text-base font-semibold">Tin nhắn</h1>
          <p className="text-xs text-muted-foreground">
            {scope === "customer"
              ? "Trò chuyện với các cửa hàng"
              : "Khách hàng hỏi cửa hàng của bạn"}
          </p>
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto"
          data-testid="chat-conversation-list"
        >
          {listQuery.isLoading ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : listQuery.isError ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center text-sm">
              <p className="text-destructive">
                {listQuery.error instanceof ApiError
                  ? listQuery.error.message
                  : "Không tải được danh sách tin nhắn."}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void listQuery.refetch()}
              >
                Thử lại
              </Button>
            </div>
          ) : visibleConversations.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
              <MessageCircle className="size-8 opacity-40" />
              <p>Chưa có cuộc trò chuyện nào.</p>
              {scope === "customer" ? (
                <p className="text-xs">
                  Bấm &quot;Chat với shop&quot; ở trang cửa hàng hoặc sản phẩm
                  để bắt đầu.
                </p>
              ) : null}
            </div>
          ) : (
            <ul className="divide-y">
              {visibleConversations.map((item) => {
                const name =
                  scope === "customer"
                    ? item.store.name
                    : item.customer.fullName;
                const avatar =
                  scope === "customer"
                    ? item.store.logoUrl
                    : item.customer.avatarUrl;
                const active = item.id === selectedId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openConversation(item.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/50",
                        active && "bg-primary/5",
                      )}
                      data-testid="chat-conversation-item"
                    >
                      {scope === "customer" ? (
                        <div className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
                          {avatar ? (
                            <SafeImage src={avatar} alt={name} />
                          ) : (
                            <Store className="size-4 text-muted-foreground" />
                          )}
                        </div>
                      ) : (
                        <UserAvatar src={avatar} name={name} size={40} />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "truncate text-sm",
                              item.unreadCount > 0
                                ? "font-semibold"
                                : "font-medium",
                            )}
                          >
                            {name}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {lastActivityLabel(item)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs text-muted-foreground">
                            {item.lastMessagePreview ?? "Chưa có tin nhắn"}
                          </span>
                          {item.unreadCount > 0 ? (
                            <span
                              className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white"
                              data-testid="chat-conversation-unread"
                            >
                              {item.unreadCount > 99 ? "99+" : item.unreadCount}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      <section
        className={cn(
          "min-h-0 flex-col",
          selectedId ? "flex" : "hidden lg:flex",
        )}
      >
        {selected ? (
          <ChatThread
            key={selected.id}
            scope={scope}
            conversation={selected}
            pendingProductSlug={pendingProductSlug}
            pendingOrderId={pendingOrderId}
            onClearAttachment={clearAttachment}
            onBack={() => router.push(pathname)}
          />
        ) : selectedId && (detailQuery.isError || listQuery.isError) ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
            <p>Không tìm thấy cuộc trò chuyện.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => router.push(pathname)}
            >
              Về danh sách
            </Button>
          </div>
        ) : selectedId ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            Đang mở cuộc trò chuyện...
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <MessageCircle className="size-10 opacity-30" />
            <p>Chọn một cuộc trò chuyện để xem tin nhắn.</p>
          </div>
        )}
      </section>
    </div>
  );
}
