"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AccountShell } from "@/components/shop/account-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { notificationHref } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/types/shop";

function NotificationsList() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);

  const listQuery = useQuery({
    queryKey: ["notifications", "account-list", { filter, page }],
    queryFn: ({ signal }) =>
      api.getPage<NotificationItem>("/notifications", {
        query: {
          isRead: filter === "unread" ? false : undefined,
          page,
          limit: 15,
        },
        signal,
      }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/${id}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => api.patch("/notifications/read-all"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const items = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>Thông báo</CardTitle>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={filter === "all" ? "default" : "outline"}
            className="cursor-pointer px-3 py-1"
            onClick={() => {
              setFilter("all");
              setPage(1);
            }}
          >
            Tất cả
          </Badge>
          <Badge
            variant={filter === "unread" ? "default" : "outline"}
            className="cursor-pointer px-3 py-1"
            onClick={() => {
              setFilter("unread");
              setPage(1);
            }}
          >
            Chưa đọc
          </Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={markAllMutation.isPending}
            onClick={() => markAllMutation.mutate()}
          >
            <CheckCheck className="size-4" />
            Đọc tất cả
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {listQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : listQuery.isError ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-destructive">
              {listQuery.error instanceof ApiError
                ? listQuery.error.message
                : "Không thể tải thông báo lúc này."}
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
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <Bell className="size-8 opacity-40" />
            <p>Không có thông báo nào.</p>
          </div>
        ) : (
          <div className="divide-y rounded-xl border">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (!item.isRead) {
                    markReadMutation.mutate(item.id);
                  }
                  const href = notificationHref(item);
                  if (href) {
                    router.push(href);
                  }
                }}
                className={cn(
                  "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/40",
                  !item.isRead && "bg-primary/5",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium">{item.title}</span>
                  {!item.isRead ? (
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">{item.body}</p>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(item.createdAt)}
                </span>
              </button>
            ))}
          </div>
        )}

        {meta && meta.totalPages > 1 ? (
          <div className="flex items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Trước
            </Button>
            <span className="text-xs text-muted-foreground">
              Trang {meta.page} / {meta.totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Sau
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default function NotificationsPage() {
  return (
    <AccountShell>
      <NotificationsList />
    </AccountShell>
  );
}
