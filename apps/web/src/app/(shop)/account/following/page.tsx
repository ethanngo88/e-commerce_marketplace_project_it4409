"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Package, Store, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AccountShell } from "@/components/shop/account-shell";
import { followStatusKey } from "@/components/shop/follow-store-button";
import { SafeImage } from "@/components/shop/safe-image";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";
import type { FollowedStore, FollowStatus } from "@/types/social";

function FollowingList() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["follows", "stores", page],
    queryFn: ({ signal }) =>
      api.getPage<FollowedStore>("/follows/stores", {
        query: { page, limit: 12 },
        signal,
      }),
  });

  const unfollowMutation = useMutation({
    mutationFn: (slug: string) =>
      api.delete<FollowStatus>(`/follows/stores/${encodeURIComponent(slug)}`),
    onSuccess: (status, slug) => {
      setError(null);
      // Bỏ shop cuối cùng của một trang sau trang 1: lùi về trang trước.
      if (stores.length === 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
      queryClient.setQueryData(followStatusKey(slug), status);
      void queryClient.invalidateQueries({ queryKey: ["follows", "stores"] });
      void queryClient.invalidateQueries({ queryKey: ["follows", "products"] });
    },
    onError: (err) => {
      setError(
        err instanceof ApiError ? err.message : "Không thể bỏ theo dõi lúc này.",
      );
    },
  });

  const stores = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>Shop đang theo dõi</CardTitle>
        <Button asChild variant="outline" size="sm">
          <Link href="/products?followed=true">
            <Package className="size-4" />
            Sản phẩm từ shop đang theo dõi
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        {listQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : listQuery.isError ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-destructive">
              {listQuery.error instanceof ApiError
                ? listQuery.error.message
                : "Không tải được danh sách cửa hàng."}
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
        ) : stores.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <Heart className="size-8 opacity-40" />
            <p>Bạn chưa theo dõi cửa hàng nào.</p>
            <p className="text-xs">
              Bấm &quot;Theo dõi&quot; ở trang cửa hàng để nhận thông báo khi
              shop có sản phẩm mới.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2" data-testid="followed-stores">
            {stores.map((store) => (
              <div
                key={store.id}
                className="flex items-start gap-3 rounded-xl border p-3"
                data-testid="followed-store-card"
              >
                <div className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
                  {store.logoUrl ? (
                    <SafeImage src={store.logoUrl} alt={store.name} />
                  ) : (
                    <Store className="size-6 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Link
                    href={`/stores/${store.slug}`}
                    className="block truncate font-semibold hover:text-primary hover:underline"
                  >
                    {store.name}
                  </Link>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Package className="size-3.5" />
                      {formatNumber(store.productCount)} sản phẩm
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3.5" />
                      {formatNumber(store.followerCount)} người theo dõi
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Theo dõi từ {formatDate(store.followedAt)}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={
                      unfollowMutation.isPending &&
                      unfollowMutation.variables === store.slug
                    }
                    onClick={() => unfollowMutation.mutate(store.slug)}
                    data-testid="unfollow-store-button"
                  >
                    Bỏ theo dõi
                  </Button>
                </div>
              </div>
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

export default function FollowingPage() {
  return (
    <AccountShell>
      <FollowingList />
    </AccountShell>
  );
}
