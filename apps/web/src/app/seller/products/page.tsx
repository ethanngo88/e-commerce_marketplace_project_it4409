"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  EyeOff,
  Package,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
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
import { formatDate, formatVnd } from "@/lib/format";
import type { ProductStatus, SellerProductSummary } from "@/types/seller";

export default function SellerProductsPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<ProductStatus | "">("");
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
    productId?: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SellerProductSummary | null>(
    null,
  );

  const productsQuery = useQuery({
    queryKey: ["seller", "products", { q, status, page }],
    queryFn: ({ signal }) =>
      api.getPage<SellerProductSummary>("/seller/products", {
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
    }: {
      id: string;
      nextStatus: "ACTIVE" | "HIDDEN";
    }) =>
      api.patch<{ id: string; status: ProductStatus }>(
        `/seller/products/${id}/status`,
        { status: nextStatus },
      ),
    onSuccess: (res) => {
      setFeedback({
        type: "success",
        text:
          res.status === "ACTIVE"
            ? "Đã đăng bán sản phẩm lên sàn."
            : "Đã ẩn sản phẩm khỏi tìm kiếm công khai.",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
    },
    onError: (err, vars) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật trạng thái sản phẩm.",
        productId: vars.id,
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/seller/products/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      setFeedback({
        type: "success",
        text: "Đã xóa sản phẩm thành công.",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
    },
    onError: (err) => {
      setDeleteTarget(null);
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể xóa sản phẩm.",
      });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  const columns: DataTableColumn<SellerProductSummary>[] = [
    {
      key: "name",
      header: "Sản phẩm",
      cell: (row) => (
        <div className="flex min-w-56 items-center gap-3">
          {row.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={row.thumbnailUrl}
              alt={row.name}
              className="size-11 shrink-0 rounded-lg border object-cover"
            />
          ) : (
            <div className="flex size-11 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
              <Package className="size-4" />
            </div>
          )}
          <div className="min-w-0">
            <Link
              href={`/seller/products/${row.id}`}
              className="block truncate font-medium text-foreground hover:underline"
            >
              {row.name}
            </Link>
            <p className="text-xs text-muted-foreground">
              Tạo ngày {formatDate(row.createdAt)}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "minPrice",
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
      header: "Thao tác",
      className: "text-right",
      cell: (row) => (
        <div className="flex justify-end gap-1.5">
          <Button asChild type="button" variant="outline" size="sm">
            <Link href={`/seller/products/${row.id}`}>
              <Pencil className="size-3.5" />
              Chi tiết
            </Link>
          </Button>
          {row.status === "DRAFT" || row.status === "HIDDEN" ? (
            <Button
              type="button"
              size="sm"
              disabled={statusMutation.isPending}
              onClick={() =>
                statusMutation.mutate({ id: row.id, nextStatus: "ACTIVE" })
              }
            >
              <Eye className="size-3.5" />
              Đăng bán
            </Button>
          ) : row.status === "ACTIVE" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={statusMutation.isPending}
              onClick={() =>
                statusMutation.mutate({ id: row.id, nextStatus: "HIDDEN" })
              }
            >
              <EyeOff className="size-3.5" />
              Ẩn
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Xóa ${row.name}`}
            onClick={() => setDeleteTarget(row)}
          >
            <Trash2 className="size-3.5 text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Quản lý sản phẩm
          </h1>
          <p className="text-sm text-muted-foreground">
            Tạo mới, chỉnh sửa biến thể, tải ảnh và bật/tắt trạng thái bán hàng.
          </p>
        </div>
        <Button asChild data-testid="add-product-btn">
          <Link href="/seller/products/new">
            <Plus className="size-4" />
            Thêm sản phẩm
          </Link>
        </Button>
      </div>

      {feedback ? (
        <div
          className={
            feedback.type === "error"
              ? "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : "rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          }
        >
          <span>{feedback.text}</span>
          {feedback.type === "error" && feedback.productId ? (
            <Button asChild variant="outline" size="xs">
              <Link href={`/seller/products/${feedback.productId}`}>
                Mở trang chi tiết
              </Link>
            </Button>
          ) : null}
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
            placeholder="Tìm theo tên sản phẩm..."
            data-testid="seller-products-search"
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
          data-testid="seller-products-status-filter"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang bán (ACTIVE)</option>
          <option value="DRAFT">Bản nháp (DRAFT)</option>
          <option value="HIDDEN">Đang ẩn (HIDDEN)</option>
          <option value="BANNED">Bị cấm (BANNED)</option>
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
              ? "Không tải được danh sách sản phẩm."
              : null
        }
        emptyMessage="Cửa hàng chưa có sản phẩm nào."
        meta={productsQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={deleteTarget !== null}
        title="Xác nhận xóa sản phẩm"
        description={
          deleteTarget
            ? `Bạn có chắc muốn xóa "${deleteTarget.name}"? Sản phẩm sẽ bị ẩn khỏi cửa hàng và không thể khôi phục qua giao diện.`
            : undefined
        }
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                }
              }}
            >
              {deleteMutation.isPending ? "Đang xóa..." : "Xóa sản phẩm"}
            </Button>
          </>
        }
      />
    </div>
  );
}
