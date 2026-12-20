"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { notificationLink } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/types/admin";

/**
 * Một dòng thông báo, dùng chung cho chuông và trang thông báo. Có trang liên quan thì là
 * liên kết (mở được trong tab mới); không có thì bấm chỉ để đánh dấu đã đọc.
 */
export function NotificationRow({
  item,
  compact = false,
  onNavigate,
}: {
  item: NotificationItem;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const queryClient = useQueryClient();
  const link = notificationLink(item);

  const markReadMutation = useMutation({
    mutationFn: () => api.patch(`/notifications/${item.id}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  function handleClick() {
    if (!item.isRead) {
      markReadMutation.mutate();
    }
    if (link) {
      // Dữ liệu vừa đổi: bỏ bản đã cache để trang mở ra có dữ liệu mới.
      for (const queryKey of [
        ["orders"],
        ["seller", "orders"],
        ["admin", "sellers"],
        ["admin", "payments"],
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      onNavigate?.();
    }
  }

  const className = cn(
    "flex w-full flex-col gap-1 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none",
    compact ? "px-3.5 py-2.5 text-xs" : "px-4 py-3 text-sm",
    !item.isRead && "bg-primary/5",
  );

  const content = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="font-medium text-foreground">{item.title}</span>
        {!item.isRead ? (
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
            <span className="sr-only">Chưa đọc</span>
          </span>
        ) : null}
      </span>
      <span
        className={cn("block text-muted-foreground", compact && "line-clamp-2")}
      >
        {item.body}
      </span>
      <span
        className={cn(
          "flex items-center justify-between gap-2 text-muted-foreground",
          compact ? "text-[11px]" : "text-xs",
        )}
      >
        {formatDateTime(item.createdAt)}
        {link ? (
          <span className="inline-flex shrink-0 items-center font-medium text-primary">
            {link.label}
            <ChevronRight className="size-3.5" />
          </span>
        ) : null}
      </span>
    </>
  );

  return link ? (
    <Link
      href={link.href}
      onClick={handleClick}
      className={className}
      data-testid="notification-link"
    >
      {content}
    </Link>
  ) : (
    <button type="button" onClick={handleClick} className={className}>
      {content}
    </button>
  );
}
