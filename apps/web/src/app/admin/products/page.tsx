"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, RotateCcw, Search, Star } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import type { AdminProductItem, ProductStatus } from "@/types/admin";

export default function AdminProductsPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<ProductStatus | "">("");
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [dialogTarget, setDialogTarget] = useState<{
    product: AdminProductItem;
    nextStatus: "BANNED" | "HIDDEN";
  } | null>(null);
  const [reason, setReason] = useState("");

  const productsQuery = useQuery({
    queryKey: ["admin", "products", { q, status, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminProductItem>("/admin/products", {
        query: {
          q: q || undefined,
          status: status || undefined,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const statusMutation = useMutation({
    mutationFn: ({
      id,
      nextStatus,
      nextReason,
    }: {
      id: string;
      nextStatus: "BANNED" | "HIDDEN";
      nextReason?: string;
    }) =>
      api.patch(`/admin/products/${id}/status`, {
        status: nextStatus,
        ...(nextReason ? { reason: nextReason } : {}),
      }),
    onSuccess: () => {
      setDialogTarget(null);
      setReason("");
      setFeedback({
        type: "success",
        text: "Đã cập nhật trạng thái kiểm duyệt sản phẩm.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật trạng thái sản phẩm",
      });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  const columns: DataTableColumn<AdminProductItem>[] = [
    {
      key: "name",
      header: "Sản phẩm",
      cell: (row) => (
        <div className="min-w-52">
          <p className="font-medium text-foreground">{row.name}</p>
          <p className="text-xs text-muted-foreground">
            {row.store.name} · {row.category.name}
          </p>
        </div>
      ),
    },
    {
      key: "price",
      header: "Giá từ",
      cell: (row) => (
        <span className="whitespace-nowrap font-medium">
          {formatVnd(row.minPrice)}
        </span>
      ),
    },
    {
      key: "metrics",
      header: "Đánh giá / Đã bán",
      cell: (row) => (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Star className="size-3.5 fill-amber-400 text-amber-400" />
          <span>
            {row.ratingAvg.toFixed(1)} ({row.ratingCount}) · Đã bán{" "}
            {row.soldCount}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "actions",
      header: "Kiểm duyệt",
      className: "text-right",
      cell: (row) =>
        row.status === "BANNED" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setReason("");
              setDialogTarget({ product: row, nextStatus: "HIDDEN" });
            }}
          >
            <RotateCcw className="size-3.5" />
            Gỡ cấm
          </Button>
        ) : (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => {
              setReason("");
              setDialogTarget({ product: row, nextStatus: "BANNED" });
            }}
          >
            <Ban className="size-3.5" />
            Cấm bán
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Kiểm duyệt sản phẩm
        </h1>
        <p className="text-sm text-muted-foreground">
          Quản lý sản phẩm toàn sàn; gỡ cấm sẽ đưa sản phẩm về HIDDEN để người
          bán tự bật lại.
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

      <form
        onSubmit={handleSearch}
        className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3"
      >
        <div className="min-w-56 flex-1">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên sản phẩm hoặc cửa hàng..."
          />
        </div>
        <select
          aria-label="Lọc trạng thái sản phẩm"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as ProductStatus | "");
            setPage(1);
          }}
          className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang bán (ACTIVE)</option>
          <option value="DRAFT">Bản nháp (DRAFT)</option>
          <option value="HIDDEN">Đang ẩn (HIDDEN)</option>
          <option value="BANNED">Đã cấm (BANNED)</option>
        </select>
        <Button type="submit" size="sm">
          <Search className="size-3.5" />
          Tìm
        </Button>
      </form>

      <DataTable
        columns={columns}
        rows={productsQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={productsQuery.isLoading}
        errorMessage={
          productsQuery.error instanceof ApiError
            ? productsQuery.error.message
            : productsQuery.isError
              ? "Không tải được danh sách sản phẩm"
              : null
        }
        meta={productsQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={dialogTarget !== null}
        title={
          dialogTarget?.nextStatus === "BANNED"
            ? "Cấm bán sản phẩm"
            : "Gỡ cấm sản phẩm"
        }
        description={
          dialogTarget
            ? dialogTarget.nextStatus === "BANNED"
              ? `Sản phẩm "${dialogTarget.product.name}" sẽ bị ẩn khỏi sàn và người bán không thể tự chỉnh sửa.`
              : `Đưa sản phẩm "${dialogTarget.product.name}" về trạng thái HIDDEN để người bán tự kiểm tra và bật lại?`
            : undefined
        }
        onClose={() => setDialogTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant={
                dialogTarget?.nextStatus === "BANNED"
                  ? "destructive"
                  : "default"
              }
              disabled={statusMutation.isPending}
              onClick={() => {
                if (dialogTarget) {
                  statusMutation.mutate({
                    id: dialogTarget.product.id,
                    nextStatus: dialogTarget.nextStatus,
                    nextReason: reason.trim() || undefined,
                  });
                }
              }}
            >
              {statusMutation.isPending ? "Đang xử lý..." : "Xác nhận"}
            </Button>
          </>
        }
      >
        {dialogTarget?.nextStatus === "BANNED" ? (
          <div className="space-y-1.5">
            <label htmlFor="product-ban-reason" className="text-sm font-medium">
              Lý do cấm (tùy chọn)
            </label>
            <textarea
              id="product-ban-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Sản phẩm vi phạm chính sách bản quyền..."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        ) : null}
      </ActionDialog>
    </div>
  );
}
