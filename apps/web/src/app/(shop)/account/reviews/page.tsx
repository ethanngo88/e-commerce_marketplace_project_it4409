"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Star } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { AccountShell } from "@/components/shop/account-shell";
import { SafeImage } from "@/components/shop/safe-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MyReviewItem } from "@/types/shop";

const EDIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function MyReviewsContent() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [nowMs] = useState(() => Date.now());
  const [editing, setEditing] = useState<MyReviewItem | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reviewsQuery = useQuery({
    queryKey: ["reviews", "me", { page }],
    queryFn: ({ signal }) =>
      api.getPage<MyReviewItem>("/reviews/me", {
        query: { page, limit: 10 },
        signal,
      }),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; rating: number; comment: string | null }) =>
      api.patch(`/reviews/${payload.id}`, {
        rating: payload.rating,
        comment: payload.comment,
      }),
    onSuccess: () => {
      setEditing(null);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["reviews", "me"] });
    },
    onError: (err) => {
      setError(
        err instanceof ApiError ? err.message : "Không thể cập nhật đánh giá",
      );
    },
  });

  function openEdit(item: MyReviewItem) {
    setEditing(item);
    setRating(item.rating);
    setComment(item.comment ?? "");
    setError(null);
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    updateMutation.mutate({
      id: editing.id,
      rating,
      comment: comment.trim() ? comment.trim() : null,
    });
  }

  const items = reviewsQuery.data?.data ?? [];
  const meta = reviewsQuery.data?.meta;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Đánh giá của tôi</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {reviewsQuery.isLoading ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-xl bg-muted" />
            <div className="h-24 animate-pulse rounded-xl bg-muted" />
          </div>
        ) : reviewsQuery.isError ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-destructive">
              {reviewsQuery.error instanceof ApiError
                ? reviewsQuery.error.message
                : "Không thể tải danh sách đánh giá lúc này."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void reviewsQuery.refetch()}
            >
              Thử lại
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <Star className="size-8 opacity-40" />
            <p>Bạn chưa viết đánh giá nào.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const canEdit =
                nowMs - new Date(item.createdAt).getTime() <= EDIT_WINDOW_MS;
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex gap-3">
                    <Link
                      href={`/products/${item.product.slug}`}
                      className="relative size-16 shrink-0 overflow-hidden rounded-lg border bg-muted"
                    >
                      <SafeImage
                        src={item.product.thumbnailUrl}
                        alt={item.product.name}
                      />
                    </Link>
                    <div className="space-y-1">
                      <Link
                        href={`/products/${item.product.slug}`}
                        className="text-sm font-medium hover:text-primary"
                      >
                        {item.product.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        Phân loại: {item.variantName} ·{" "}
                        {formatDate(item.createdAt)}
                      </p>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: 5 }, (_, idx) => (
                          <Star
                            key={idx}
                            className={cn(
                              "size-3.5",
                              idx < item.rating
                                ? "fill-amber-400 text-amber-400"
                                : "text-muted-foreground/30",
                            )}
                          />
                        ))}
                        {item.isHidden ? (
                          <Badge variant="outline" className="ml-2">
                            Đã ẩn bởi quản trị viên
                          </Badge>
                        ) : null}
                      </div>
                      {item.comment ? (
                        <p className="pt-1 text-sm">{item.comment}</p>
                      ) : null}
                    </div>
                  </div>

                  {canEdit ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => openEdit(item)}
                    >
                      <Pencil className="size-3.5" />
                      Chỉnh sửa
                    </Button>
                  ) : null}
                </div>
              );
            })}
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

      <ActionDialog
        open={Boolean(editing)}
        title="Chỉnh sửa đánh giá"
        description={editing?.product.name}
        onClose={() => setEditing(null)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Số sao</p>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`${star} sao`}
                  aria-pressed={rating === star}
                  className="p-1"
                >
                  <Star
                    className={cn(
                      "size-6",
                      star <= rating
                        ? "fill-amber-400 text-amber-400"
                        : "text-muted-foreground/30",
                    )}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-review-comment" className="text-sm font-medium">
              Nhận xét
            </label>
            <textarea
              id="edit-review-comment"
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
            />
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditing(null)}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Đang lưu..." : "Lưu đánh giá"}
            </Button>
          </div>
        </form>
      </ActionDialog>
    </Card>
  );
}

export default function MyReviewsPage() {
  return (
    <AccountShell>
      <MyReviewsContent />
    </AccountShell>
  );
}
