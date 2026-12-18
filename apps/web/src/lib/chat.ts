import type { ChatMessage, ChatScope } from "@/types/social";

/** Đọc tin mới khi đang mở một cuộc trò chuyện (doc 03 mục 6.15: polling, không WebSocket). */
export const CHAT_POLL_INTERVAL_MS = 3_000;
/** Làm mới danh sách cuộc trò chuyện. */
export const CHAT_LIST_REFRESH_MS = 15_000;
/** Badge số tin chưa đọc trên header và menu Seller Center, cùng nhịp với chuông thông báo. */
export const CHAT_UNREAD_REFRESH_MS = 30_000;
/** Khớp giới hạn của API (`MAX_MESSAGE_LENGTH`). */
export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export function chatBasePath(scope: ChatScope): string {
  return scope === "customer" ? "/conversations" : "/seller/conversations";
}

export function chatPagePath(scope: ChatScope): string {
  return scope === "customer" ? "/messages" : "/seller/messages";
}

export const chatKeys = {
  root: (scope: ChatScope) => ["chat", scope] as const,
  list: (scope: ChatScope) => ["chat", scope, "list"] as const,
  unread: (scope: ChatScope) => ["chat", scope, "unread"] as const,
  conversation: (scope: ChatScope, id: string | null) =>
    ["chat", scope, "conversation", id] as const,
};

/** Gộp tin theo id (polling và gửi tin có thể trả lại cùng một tin), xếp cũ trước mới sau. */
export function mergeMessages(
  current: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  if (incoming.length === 0) {
    return current;
  }
  const byId = new Map<string, ChatMessage>();
  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id.localeCompare(b.id)
      : a.createdAt.localeCompare(b.createdAt),
  );
}
