"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  PackageCheck,
  Search,
  Truck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import type { SellerOrder, SellerOrderStatus } from "@/types/seller";

const STATUS_TABS: Array<{ value: SellerOrderStatus | ""; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "PENDING", label: "Chờ xác nhận" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "SHIPPING", label: "Đang giao" },
  { value: "DELIVERED", label: "Đã giao" },
  { value: "COMPLETED", label: "Hoàn tất" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const VALID_STATUSES = new Set<string>([
  "PENDING",
  "CONFIRMED",
  "SHIPPING",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
]);

function SellerOrdersContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const initialStatus = searchParams.get("status") ?? "";
  const [status, setStatus] = useState<SellerOrderStatus | "">(
    VALID_STATUSES.has(initialStatus)
      ? (initialStatus as SellerOrderStatus)
      : "",
  );
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [cancelTarget, setCancelTarget] = useState<SellerOrder | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const ordersQuery = useQuery({
    queryKey: ["seller", "orders", { status, q, page }],
    queryFn: ({ signal }) =>
      api.getPage<SellerOrder>("/seller/orders", {
        query: {
          status: status || undefined,
          q: q || undefined,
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
      reason,
    }: {
      id: string;
      nextStatus: "CONFIRMED" | "SHIPPING" | "DELIVERED" | "CANCELLED";
      reason?: string;
    }) =>
      api.patch<SellerOrder>(`/seller/orders/${id}/status`, {
        status: nextStatus,
        ...(reason ? { reason } : {}),
      }),
    onSuccess: (updated) => {
      setCancelTarget(null);
      setCancelReason("");
      setFeedback({
        type: "success",
        text: `Đã cập nhật trạng thái kiện hàng ${updated.code}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["seller", "orders"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "inventory"] });
    },
    onError: (err) => {
      setCancelTarget(null);
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật trạng thái đơn hàng.",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller", "orders"] });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  const columns: DataTableColumn<SellerOrder>[] = [
    {
      key: "code",
      header: "Mã kiện / Đơn",
      cell: (row) => (
        <div>
          <Link
            href={`/seller/orders/${row.id}`}
            className="font-mono text-xs font-semibold hover:underline"
          >
            {row.code}
          </Link>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Đơn: {row.orderCode}</span>
            <Badge variant="outline" className="px-1.5 text-[10px]">
              {row.paymentMethod}
            </Badge>
          </div>
        </div>
      ),
    },
    {
      key: "shipping",
      header: "Người nhận",
      cell: (row) => (
        <div className="min-w-36">
          <p className="font-medium">{row.shipping.name}</p>
          <p className="text-xs text-muted-foreground">{row.shipping.phone}</p>
        </div>
      ),
    },
    {
      key: "items",
      header: "Sản phẩm",
      cell: (row) => (
        <div className="max-w-52">
          <p className="truncate text-sm">
            {row.items[0]?.productName ?? "—"}
          </p>
          <p className="text-xs text-muted-foreground">
            {row.items.length} mặt hàng
          </p>
        </div>
      ),
    },
    {
      key: "total",
      header: "Tổng kiện",
      cell: (row) => (
        <span className="whitespace-nowrap font-semibold">
          {formatVnd(row.total)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => <StatusBadge status={row.status} kind="package" />,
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
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button asChild type="button" variant="outline" size="sm">
            <Link href={`/seller/orders/${row.id}`}>
              <Eye className="size-3.5" />
              Chi tiết
            </Link>
          </Button>
          {row.status === "PENDING" ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({ id: row.id, nextStatus: "CONFIRMED" })
                }
                data-testid={`confirm-order-${row.code}`}
              >
                <CheckCircle2 className="size-3.5" />
                Xác nhận
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setCancelReason("");
                  setCancelTarget(row);
                }}
                data-testid={`cancel-order-${row.code}`}
              >
                <XCircle className="size-3.5" />
                Hủy
              </Button>
            </>
          ) : null}
          {row.status === "CONFIRMED" ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({ id: row.id, nextStatus: "SHIPPING" })
                }
                data-testid={`ship-order-${row.code}`}
              >
                <Truck className="size-3.5" />
                Giao vận chuyển
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setCancelReason("");
                  setCancelTarget(row);
                }}
              >
                <XCircle className="size-3.5" />
                Hủy
              </Button>
            </>
          ) : null}
          {row.status === "SHIPPING" ? (
            <Button
              type="button"
              size="sm"
              disabled={statusMutation.isPending}
              onClick={() =>
                statusMutation.mutate({ id: row.id, nextStatus: "DELIVERED" })
              }
              data-testid={`deliver-order-${row.code}`}
            >
              <PackageCheck className="size-3.5" />
              Đã giao hàng
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quản lý đơn hàng</h1>
        <p className="text-sm text-muted-foreground">
          Xác nhận, bàn giao vận chuyển và cập nhật giao hàng cho các kiện hàng
          của cửa hàng.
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
          {STATUS_TABS.map((tab) => (
            <Button
              key={tab.value || "all"}
              type="button"
              size="sm"
              variant={status === tab.value ? "default" : "ghost"}
              onClick={() => {
                setStatus(tab.value);
                setPage(1);
              }}
              data-testid={`seller-orders-tab-${tab.value || "ALL"}`}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã kiện hoặc mã đơn..."
            className="w-56"
            data-testid="seller-orders-search"
          />
          <Button type="submit" size="sm">
            <Search className="size-3.5" />
            Tìm
          </Button>
        </form>
      </div>

      <DataTable
        columns={columns}
        rows={ordersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={ordersQuery.isLoading}
        errorMessage={
          ordersQuery.error instanceof ApiError
            ? ordersQuery.error.message
            : ordersQuery.isError
              ? "Không tải được danh sách đơn hàng."
              : null
        }
        emptyMessage="Không có kiện hàng nào phù hợp."
        meta={ordersQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={cancelTarget !== null}
        title="Hủy kiện hàng"
        description={
          cancelTarget
            ? `Hủy kiện ${cancelTarget.code}? Tồn kho sẽ được hoàn lại tự động.`
            : undefined
        }
        onClose={() => setCancelTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelTarget(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                statusMutation.isPending || cancelReason.trim().length < 2
              }
              onClick={() => {
                if (cancelTarget) {
                  statusMutation.mutate({
                    id: cancelTarget.id,
                    nextStatus: "CANCELLED",
                    reason: cancelReason.trim(),
                  });
                }
              }}
              data-testid="seller-cancel-order-confirm"
            >
              {statusMutation.isPending ? "Đang hủy..." : "Xác nhận hủy"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label
            htmlFor="seller-cancel-reason"
            className="text-sm font-medium"
          >
            Lý do hủy <span className="text-destructive">*</span>
          </label>
          <textarea
            id="seller-cancel-reason"
            rows={3}
            maxLength={500}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Nhập lý do hủy đơn (tối thiểu 2 ký tự)..."
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            data-testid="seller-cancel-reason-input"
          />
        </div>
      </ActionDialog>
    </div>
  );
}

export default function SellerOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="py-10 text-center text-sm text-muted-foreground">
          Đang tải danh sách đơn hàng...
        </div>
      }
    >
      <SellerOrdersContent />
    </Suspense>
  );
}
