import type { SellerOrderStatus } from "@/types/admin";

/** `GET|PUT|DELETE /api/follows/stores/:slug` (doc 05 mục 16). */
export interface FollowStatus {
  storeId: string;
  following: boolean;
  followerCount: number;
  /** Cửa hàng của chính người đang xem: ẩn nút theo dõi và nhắn tin. */
  isOwnStore: boolean;
}

/** `GET /api/follows/stores`. */
export interface FollowedStore {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  productCount: number;
  followerCount: number;
  followedAt: string;
}

/** `GET /api/seller/followers`. */
export interface StoreFollower {
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  followedAt: string;
}

export type ChatScope = "customer" | "seller";
export type ChatParticipant = "CUSTOMER" | "SELLER";

/** `GET /api/conversations` và `GET /api/seller/conversations` (doc 05 mục 17). */
export interface Conversation {
  id: string;
  store: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    isActive: boolean;
  };
  customer: { id: string; fullName: string; avatarUrl: string | null };
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  createdAt: string;
}

export interface ChatMessageProduct {
  id: string;
  name: string;
  slug: string;
  thumbnailUrl: string | null;
  minPrice: number;
  isAvailable: boolean;
}

export interface ChatMessageOrder {
  orderId: string;
  orderCode: string;
  sellerOrderId: string;
  sellerOrderCode: string;
  status: SellerOrderStatus;
  total: number;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderRole: ChatParticipant;
  body: string;
  product: ChatMessageProduct | null;
  order: ChatMessageOrder | null;
  createdAt: string;
}

export interface ChatMessagePage {
  messages: ChatMessage[];
  hasMore: boolean;
}

export interface ChatUnreadCount {
  conversations: number;
  messages: number;
}

export interface SendMessageInput {
  body?: string;
  productId?: string;
  orderId?: string;
}
