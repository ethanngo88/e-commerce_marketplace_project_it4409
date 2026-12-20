"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NotificationRow } from "@/components/notifications/notification-row";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { NotificationItem } from "@/types/admin";

/**
 * Chuông thông báo kết nối trực tiếp T-21 (`GET /api/notifications/*`).
 * Polling số chưa đọc mỗi 30 giây theo docs/03_System_Architecture.md mục 6.13.
 */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const unreadQuery = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: ({ signal }) =>
      api.get<{ count: number }>("/notifications/unread-count", { signal }),
    refetchInterval: 30_000,
  });

  const listQuery = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: ({ signal }) =>
      api.getPage<NotificationItem>("/notifications", {
        query: { page: 1, limit: 10 },
        signal,
      }),
    enabled: open,
    // Mở chuông là để xem thông báo mới nhất, không dùng danh sách đã cache.
    staleTime: 0,
  });

  const markAllMutation = useMutation({
    mutationFn: () => api.patch("/notifications/read-all"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const unreadCount = unreadQuery.data?.count ?? 0;
  const unreadLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={
          unreadCount > 0 ? `Thông báo, ${unreadLabel} chưa đọc` : "Thông báo"
        }
        onClick={() => setOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="size-4" />
        {unreadCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">
            {unreadLabel}
          </span>
        ) : null}
      </Button>

      {open ? (
        // Mobile: canh theo header (full chiều ngang), vì chuông không nằm sát mép phải
        // nên khung neo vào chuông sẽ tràn ra ngoài mép trái màn hình.
        <div className="fixed inset-x-4 top-14 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between border-b px-3.5 py-2.5">
            <span className="text-sm font-semibold">Thông báo</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={unreadCount === 0 || markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              <CheckCheck className="size-3.5" />
              Đọc tất cả
            </Button>
          </div>

          <div className="max-h-80 divide-y overflow-y-auto">
            {listQuery.isLoading ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Đang tải thông báo...
              </div>
            ) : !listQuery.data || listQuery.data.data.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Chưa có thông báo nào.
              </div>
            ) : (
              listQuery.data.data.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  compact
                  onNavigate={() => setOpen(false)}
                />
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
