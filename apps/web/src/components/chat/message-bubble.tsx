"use client";

import { Receipt } from "lucide-react";
import Link from "next/link";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { SafeImage } from "@/components/shop/safe-image";
import { formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  ChatMessage,
  ChatMessageOrder,
  ChatMessageProduct,
  ChatScope,
} from "@/types/social";

export function formatChatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ProductAttachmentCard({
  product,
  className,
}: {
  product: ChatMessageProduct;
  className?: string;
}) {
  const content = (
    <>
      <div className="relative size-14 shrink-0 overflow-hidden rounded-md border bg-muted">
        <SafeImage src={product.thumbnailUrl} alt={product.name} />
      </div>
      <div className="min-w-0 space-y-0.5">
        <p className="line-clamp-2 text-sm font-medium">{product.name}</p>
        {product.isAvailable ? (
          <p className="text-sm font-semibold text-primary">
            {formatVnd(product.minPrice)}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Sản phẩm không còn được bán
          </p>
        )}
      </div>
    </>
  );

  const base = cn(
    "flex w-full max-w-xs items-center gap-3 rounded-lg border bg-background p-2 text-left text-foreground",
    className,
  );
  return product.isAvailable ? (
    <Link
      href={`/products/${product.slug}`}
      className={cn(base, "transition-colors hover:border-primary/50")}
      data-testid="chat-product-card"
    >
      {content}
    </Link>
  ) : (
    <div className={base} data-testid="chat-product-card">
      {content}
    </div>
  );
}

export function OrderAttachmentCard({
  order,
  scope,
  className,
}: {
  order: ChatMessageOrder;
  scope: ChatScope;
  className?: string;
}) {
  const href =
    scope === "customer"
      ? `/orders/${order.orderId}`
      : `/seller/orders/${order.sellerOrderId}`;
  return (
    <Link
      href={href}
      className={cn(
        "flex w-full max-w-xs items-center gap-3 rounded-lg border bg-background p-2.5 text-left text-foreground transition-colors hover:border-primary/50",
        className,
      )}
      data-testid="chat-order-card"
    >
      <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Receipt className="size-5" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate text-sm font-medium">
          Đơn {order.sellerOrderCode}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={order.status}
            kind="package"
            className="text-[11px]"
          />
          <span className="text-xs font-semibold">
            {formatVnd(order.total)}
          </span>
        </div>
      </div>
    </Link>
  );
}

interface MessageBubbleProps {
  message: ChatMessage;
  mine: boolean;
  scope: ChatScope;
}

export function MessageBubble({ message, mine, scope }: MessageBubbleProps) {
  return (
    <div
      className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}
      data-testid="chat-message"
      data-mine={mine ? "true" : "false"}
    >
      {message.product ? (
        <ProductAttachmentCard product={message.product} />
      ) : null}
      {message.order ? (
        <OrderAttachmentCard order={message.order} scope={scope} />
      ) : null}
      {message.body ? (
        <div
          className={cn(
            "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap sm:max-w-[70%]",
            mine
              ? "rounded-br-md bg-primary text-primary-foreground"
              : "rounded-bl-md bg-muted text-foreground",
          )}
        >
          {message.body}
        </div>
      ) : null}
      <span className="px-1 text-[11px] text-muted-foreground">
        {formatChatTime(message.createdAt)}
      </span>
    </div>
  );
}
