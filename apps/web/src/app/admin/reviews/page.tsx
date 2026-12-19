"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Star } from "lucide-react";
import { useState } from "react";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { AdminReviewItem } from "@/types/admin";

type VisibilityFilter = "all" | "visible" | "hidden";

export default function AdminReviewsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<VisibilityFilter>("all");
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const isHiddenParam =
    filter === "all" ? undefined : filter === "hidden";

  const reviewsQuery = useQuery({
    queryKey: ["admin", "reviews", { filter, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminReviewItem>("/admin/reviews", {
        query: {
          isHidden: isHiddenParam,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ id, isHidden }: { id: string; isHidden: boolean }) =>
      api.patch<AdminReviewItem>(`/admin/reviews/${id}/visibility`, {
        isHidden,
      }),
    onSuccess: (updated) => {
      setFeedback({
        type: "success",
        text: updated.isHidden
          ? "Đã ẩn đánh giá và tự động tính lại điểm rating của sản phẩm."
          : "Đã hiển thị lại đánh giá và tự động tính lại điểm rating của sản phẩm.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "reviews"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật trạng thái đánh giá",
      });
    },
  });

  const columns: DataTableColumn<AdminReviewItem>[] = [
    {
      key: "product",
      header: "Sản phẩm",
      cell: (row) => (
        <div className="min-w-44">
          <p className="font-medium text-foreground">{row.product.name}</p>
          <p className="text-xs text-muted-foreground">
            {row.user.fullName} ({row.user.email})
          </p>
        </div>
      ),
    },
    {
      key: "rating",
      header: "Đánh giá",
      cell: (row) => (
        <div className="space-y-1">
          <div className="flex items-center gap-1 font-medium max-md:justify-end">
            <Star className="size-3.5 fill-amber-400 text-amber-400" />
            <span>{row.rating} / 5</span>
          </div>
          <p className="max-w-md text-xs text-muted-foreground">
            {row.comment ?? "(Không có bình luận)"}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Hiển thị",
      cell: (row) => (
        <StatusBadge
          status={row.isHidden ? "HIDDEN" : "ACTIVE"}
          label={row.isHidden ? "Đã ẩn" : "Hiển thị"}
        />
      ),
    },
    {
      key: "createdAt",
      header: "Thời gian",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      className: "text-right",
      cell: (row) => (
        <Button
          type="button"
          size="sm"
          variant={row.isHidden ? "outline" : "destructive"}
          disabled={visibilityMutation.isPending}
          onClick={() =>
            visibilityMutation.mutate({
              id: row.id,
              isHidden: !row.isHidden,
            })
          }
        >
          {row.isHidden ? (
            <>
              <Eye className="size-3.5" />
              Hiện lại
            </>
          ) : (
            <>
              <EyeOff className="size-3.5" />
              Ẩn
            </>
          )}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Kiểm duyệt đánh giá
        </h1>
        <p className="text-sm text-muted-foreground">
          Ẩn các đánh giá spam/vi phạm; điểm đánh giá trung bình của sản phẩm
          được hệ thống tự động tính lại.
        </p>
      </div>

      {feedback ? (
        <div
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : "rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1 rounded-lg border bg-card p-1 w-fit">
        {(
          [
            { value: "all", label: "Tất cả" },
            { value: "visible", label: "Đang hiển thị" },
            { value: "hidden", label: "Đã ẩn" },
          ] as const
        ).map((tab) => (
          <Button
            key={tab.value}
            type="button"
            size="sm"
            variant={filter === tab.value ? "default" : "ghost"}
            onClick={() => {
              setFilter(tab.value);
              setPage(1);
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      <DataTable
        columns={columns}
        rows={reviewsQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={reviewsQuery.isLoading}
        errorMessage={
          reviewsQuery.error instanceof ApiError
            ? reviewsQuery.error.message
            : reviewsQuery.isError
              ? "Không tải được danh sách đánh giá"
              : null
        }
        emptyMessage="Chưa có đánh giá nào."
        meta={reviewsQuery.data?.meta}
        onPageChange={setPage}
      />
    </div>
  );
}
