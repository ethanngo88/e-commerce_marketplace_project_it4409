"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, SendHorizontal, Store, X } from "lucide-react";
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  MessageBubble,
  OrderAttachmentCard,
  ProductAttachmentCard,
} from "@/components/chat/message-bubble";
import { SafeImage } from "@/components/shop/safe-image";
import { UserAvatar } from "@/components/user/user-avatar";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import {
  CHAT_POLL_INTERVAL_MS,
  chatBasePath,
  chatKeys,
  MAX_CHAT_MESSAGE_LENGTH,
  mergeMessages,
} from "@/lib/chat";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderDetail, ProductDetail } from "@/types/shop";
import type {
  ChatMessage,
  ChatMessageOrder,
  ChatMessagePage,
  ChatMessageProduct,
  ChatScope,
  Conversation,
} from "@/types/social";

const PAGE_SIZE = 30;

type ScrollMode =
  | { kind: "bottom" }
  | { kind: "preserve"; prevHeight: number; prevTop: number }
  | { kind: "none" };

interface ChatThreadProps {
  scope: ChatScope;
  conversation: Conversation;
  /** Slug sản phẩm khách muốn hỏi (mở chat từ trang sản phẩm). */
  pendingProductSlug?: string | null;
  /** Đơn hàng khách muốn hỏi (mở chat từ trang đơn hàng). */
  pendingOrderId?: string | null;
  onClearAttachment: () => void;
  onBack: () => void;
}

/**
 * Khung tin nhắn của một cuộc trò chuyện. Tải 30 tin mới nhất, cuộn lên để xem tin cũ,
 * và hỏi tin mới mỗi 3 giây bằng `after` khi tab đang hiển thị.
 */
export function ChatThread({
  scope,
  conversation,
  pendingProductSlug,
  pendingOrderId,
  onClearAttachment,
  onBack,
}: ChatThreadProps) {
  const queryClient = useQueryClient();
  const basePath = `${chatBasePath(scope)}/${conversation.id}`;
  const messagesPath = `${basePath}/messages`;
  const myRole = scope === "customer" ? "CUSTOMER" : "SELLER";
  const canSend = scope === "seller" || conversation.store.isActive;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const messagesRef = useRef<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrollModeRef = useRef<ScrollMode>({ kind: "bottom" });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const markRead = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    api
      .post(`${basePath}/read`)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: chatKeys.list(scope) });
        void queryClient.invalidateQueries({
          queryKey: chatKeys.unread(scope),
        });
      })
      .catch(() => undefined);
  }, [basePath, queryClient, scope]);

  const appendMessages = useCallback((incoming: ChatMessage[]) => {
    const el = scrollRef.current;
    const nearBottom =
      !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    scrollModeRef.current = nearBottom ? { kind: "bottom" } : { kind: "none" };
    setMessages((prev) => mergeMessages(prev, incoming));
  }, []);

  // Trang tin mới nhất khi mở cuộc trò chuyện.
  useEffect(() => {
    const controller = new AbortController();
    api
      .get<ChatMessagePage>(messagesPath, {
        query: { limit: PAGE_SIZE },
        signal: controller.signal,
      })
      .then((page) => {
        scrollModeRef.current = { kind: "bottom" };
        setMessages(page.messages);
        setHasMoreOlder(page.hasMore);
        setLoadState("ready");
        markRead();
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadState("error");
      });
    return () => controller.abort();
  }, [messagesPath, reloadTick, markRead]);

  // Polling tin mới. Dùng setTimeout nối tiếp để hai lần hỏi không chồng lên nhau.
  useEffect(() => {
    if (loadState !== "ready") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const tick = async () => {
      let again = false;
      if (document.visibilityState === "visible") {
        const last = messagesRef.current.at(-1);
        try {
          const page = await api.get<ChatMessagePage>(messagesPath, {
            query: last
              ? { after: last.createdAt, limit: 100 }
              : { limit: PAGE_SIZE },
            signal: controller.signal,
          });
          if (stopped) return;
          if (page.messages.length > 0) {
            appendMessages(page.messages);
            if (page.messages.some((m) => m.senderRole !== myRole)) {
              markRead();
            }
          }
          again = Boolean(last) && page.hasMore;
        } catch {
          if (stopped) return;
        }
      }
      timer = setTimeout(
        () => void tick(),
        again ? 0 : CHAT_POLL_INTERVAL_MS,
      );
    };

    timer = setTimeout(() => void tick(), CHAT_POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [loadState, messagesPath, myRole, markRead, appendMessages]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const mode = scrollModeRef.current;
    if (mode.kind === "bottom") {
      el.scrollTop = el.scrollHeight;
    } else if (mode.kind === "preserve") {
      el.scrollTop = el.scrollHeight - mode.prevHeight + mode.prevTop;
    }
    scrollModeRef.current = { kind: "none" };
  }, [messages]);

  async function loadOlder() {
    const first = messagesRef.current[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await api.get<ChatMessagePage>(messagesPath, {
        query: { before: first.createdAt, limit: PAGE_SIZE },
      });
      const el = scrollRef.current;
      scrollModeRef.current = el
        ? {
            kind: "preserve",
            prevHeight: el.scrollHeight,
            prevTop: el.scrollTop,
          }
        : { kind: "none" };
      setMessages((prev) => mergeMessages(page.messages, prev));
      setHasMoreOlder(page.hasMore);
    } catch {
      // Giữ nút "Xem tin cũ hơn" để khách bấm lại.
    } finally {
      setLoadingOlder(false);
    }
  }

  // Thẻ sản phẩm hoặc đơn hàng chờ gửi kèm tin đầu tiên (chỉ phía khách).
  const productQuery = useQuery({
    queryKey: ["chat", "attach-product", pendingProductSlug],
    queryFn: ({ signal }) =>
      api.get<ProductDetail>(
        `/products/${encodeURIComponent(pendingProductSlug ?? "")}`,
        { signal },
      ),
    enabled: scope === "customer" && Boolean(pendingProductSlug),
    retry: false,
  });
  const orderQuery = useQuery({
    queryKey: ["chat", "attach-order", pendingOrderId],
    queryFn: ({ signal }) =>
      api.get<OrderDetail>(
        `/orders/${encodeURIComponent(pendingOrderId ?? "")}`,
        { signal },
      ),
    enabled:
      scope === "customer" && Boolean(pendingOrderId) && !pendingProductSlug,
    retry: false,
  });

  const attachedProduct: ChatMessageProduct | null =
    pendingProductSlug &&
    productQuery.data &&
    productQuery.data.store.id === conversation.store.id
      ? {
          id: productQuery.data.id,
          name: productQuery.data.name,
          slug: productQuery.data.slug,
          thumbnailUrl: productQuery.data.thumbnailUrl,
          minPrice: productQuery.data.minPrice,
          isAvailable: true,
        }
      : null;
  const sellerOrder = orderQuery.data?.sellerOrders.find(
    (so) => so.store.id === conversation.store.id,
  );
  const attachedOrder: ChatMessageOrder | null =
    pendingOrderId && !pendingProductSlug && orderQuery.data && sellerOrder
      ? {
          orderId: orderQuery.data.id,
          orderCode: orderQuery.data.code,
          sellerOrderId: sellerOrder.id,
          sellerOrderCode: sellerOrder.code,
          status: sellerOrder.status,
          total: sellerOrder.total,
          createdAt: orderQuery.data.createdAt,
        }
      : null;

  const trimmed = draft.trim();
  const tooLong = trimmed.length > MAX_CHAT_MESSAGE_LENGTH;
  const hasContent = trimmed !== "" || attachedProduct || attachedOrder;

  async function handleSend() {
    if (!canSend || sending || !hasContent || tooLong) return;
    setSending(true);
    setSendError(null);
    try {
      const message = await api.post<ChatMessage>(messagesPath, {
        ...(trimmed ? { body: trimmed } : {}),
        ...(attachedProduct ? { productId: attachedProduct.id } : {}),
        ...(attachedOrder && !attachedProduct
          ? { orderId: attachedOrder.orderId }
          : {}),
      });
      scrollModeRef.current = { kind: "bottom" };
      setMessages((prev) => mergeMessages(prev, [message]));
      setDraft("");
      if (attachedProduct || attachedOrder) {
        onClearAttachment();
      }
      void queryClient.invalidateQueries({ queryKey: chatKeys.list(scope) });
    } catch (err) {
      setSendError(
        err instanceof ApiError ? err.message : "Không gửi được tin nhắn.",
      );
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Bỏ qua Enter khi bộ gõ tiếng Việt đang ghép chữ (isComposing).
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void handleSend();
    }
  }

  const title =
    scope === "customer"
      ? conversation.store.name
      : conversation.customer.fullName;
  const avatarUrl =
    scope === "customer"
      ? conversation.store.logoUrl
      : conversation.customer.avatarUrl;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="chat-thread">
      <div className="flex items-center gap-3 border-b px-3 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="lg:hidden"
          aria-label="Quay lại danh sách"
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
        </Button>
        {scope === "customer" ? (
          <div className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
            {avatarUrl ? (
              <SafeImage src={avatarUrl} alt={title} />
            ) : (
              <Store className="size-4 text-muted-foreground" />
            )}
          </div>
        ) : (
          <UserAvatar src={avatarUrl} name={title} size={36} />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" data-testid="chat-thread-title">
            {title}
          </p>
          {scope === "customer" ? (
            <Link
              href={`/stores/${conversation.store.slug}`}
              className="text-xs text-muted-foreground hover:text-primary hover:underline"
            >
              Xem cửa hàng
            </Link>
          ) : (
            <p className="text-xs text-muted-foreground">Khách hàng</p>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4"
        data-testid="chat-messages"
      >
        {loadState === "loading" ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Đang tải tin nhắn...
          </div>
        ) : loadState === "error" ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm">
            <p className="text-destructive">Không tải được tin nhắn.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setLoadState("loading");
                setReloadTick((n) => n + 1);
              }}
            >
              Thử lại
            </Button>
          </div>
        ) : (
          <>
            {hasMoreOlder ? (
              <div className="flex justify-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={loadingOlder}
                  onClick={() => void loadOlder()}
                >
                  {loadingOlder ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : null}
                  Xem tin cũ hơn
                </Button>
              </div>
            ) : null}
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-sm text-muted-foreground">
                <p>Chưa có tin nhắn nào.</p>
                {scope === "customer" ? (
                  <p className="text-xs">
                    Hãy gửi câu hỏi đầu tiên cho {conversation.store.name}.
                  </p>
                ) : null}
              </div>
            ) : (
              messages.map((message, index) => {
                const day = formatDate(message.createdAt);
                const showDay =
                  index === 0 ||
                  formatDate(messages[index - 1].createdAt) !== day;
                return (
                  <Fragment key={message.id}>
                    {showDay ? (
                      <div className="flex justify-center">
                        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground">
                          {day}
                        </span>
                      </div>
                    ) : null}
                    <MessageBubble
                      message={message}
                      mine={message.senderRole === myRole}
                      scope={scope}
                    />
                  </Fragment>
                );
              })
            )}
          </>
        )}
      </div>

      <div className="space-y-2 border-t p-3">
        {attachedProduct || attachedOrder ? (
          <div className="flex items-start gap-2 rounded-lg bg-muted/50 p-2">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs text-muted-foreground">
                Gửi kèm tin nhắn tiếp theo:
              </p>
              {attachedProduct ? (
                <ProductAttachmentCard product={attachedProduct} />
              ) : attachedOrder ? (
                <OrderAttachmentCard order={attachedOrder} scope={scope} />
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Bỏ thẻ đính kèm"
              onClick={onClearAttachment}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        ) : null}

        {canSend ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSend();
            }}
          >
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              maxLength={MAX_CHAT_MESSAGE_LENGTH + 200}
              placeholder="Nhập tin nhắn... (Enter để gửi, Shift + Enter để xuống dòng)"
              aria-label="Nội dung tin nhắn"
              className="max-h-40 min-h-[44px] flex-1 resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
              data-testid="chat-input"
            />
            <Button
              type="submit"
              disabled={sending || !hasContent || tooLong}
              aria-label="Gửi tin nhắn"
              data-testid="chat-send-button"
            >
              {sending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <SendHorizontal className="size-4" />
              )}
              <span className="hidden sm:inline">Gửi</span>
            </Button>
          </form>
        ) : (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-center text-xs text-muted-foreground">
            Cửa hàng đã ngừng hoạt động, bạn chỉ xem lại được tin nhắn cũ.
          </p>
        )}

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className={cn("text-destructive", !sendError && "invisible")}>
            {sendError ?? "."}
          </span>
          {trimmed.length > MAX_CHAT_MESSAGE_LENGTH - 200 ? (
            <span
              className={cn(
                "text-muted-foreground",
                tooLong && "font-medium text-destructive",
              )}
            >
              {formatNumber(trimmed.length)}/
              {formatNumber(MAX_CHAT_MESSAGE_LENGTH)}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
