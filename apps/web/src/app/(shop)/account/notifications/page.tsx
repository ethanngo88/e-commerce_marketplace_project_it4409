"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useState } from "react";
import { NotificationRow } from "@/components/notifications/notification-row";
import { AccountShell } from "@/components/shop/account-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import type { NotificationItem } from "@/types/shop";

const FILTERS = [
  { value: "all", label: "Tất cả" },
  { value: "unread", label: "Chưa đọc" },
] as const;

function NotificationsList() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("all");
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
          {FILTERS.map((option) => (
            <Badge
              key={option.value}
              variant={filter === option.value ? "default" : "outline"}
              className="h-6 cursor-pointer px-3 py-1"
              asChild
            >
              <button
                type="button"
                aria-pressed={filter === option.value}
                onClick={() => {
                  setFilter(option.value);
                  setPage(1);
                }}
              >
                {option.label}
              </button>
            </Badge>
          ))}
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
          <div className="divide-y overflow-hidden rounded-xl border">
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} />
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
