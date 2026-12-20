"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, Search, XCircle } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { OrderDiscountLines } from "@/components/shop/order-discount-lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import type {
  AdminOrderDetail,
  AdminOrderSummary,
  AdminSellerOrder,
  OrderStatus,
} from "@/types/admin";

export default function AdminOrdersPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [page, setPage] = useState(1);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AdminSellerOrder | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders", { q, status, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminOrderSummary>("/admin/orders", {
        query: {
          q: q || undefined,
          status: status || undefined,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ["admin", "orders", "detail", selectedOrderId],
    queryFn: ({ signal }) =>
      api.get<AdminOrderDetail>(`/admin/orders/${selectedOrderId}`, { signal }),
    enabled: selectedOrderId !== null,
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`/admin/seller-orders/${id}/cancel`, { reason }),
    onSuccess: () => {
      setCancelTarget(null);
      setCancelReason("");
      setFeedback({
        type: "success",
        text: "Đã hủy kiện hàng và tự động hoàn kho.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Không thể hủy kiện hàng",
      });
    },
  });

  const completeMutation = useMutation({
    mutationFn: (id: string) => api.post(`/admin/seller-orders/${id}/complete`),
    onSuccess: () => {
      setFeedback({
        type: "success",
        text: "Đã đánh dấu kiện hàng hoàn tất thay khách hàng.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "stats", "overview"],
      });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể hoàn tất kiện hàng",
      });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  const columns: DataTableColumn<AdminOrderSummary>[] = [
    {
      key: "code",
      header: "Mã đơn",
      cell: (row) => (
        <div>
          <p className="font-mono text-xs font-semibold">{row.code}</p>
          <p className="text-xs text-muted-foreground">
            {row.sellerOrderCount} kiện · {row.paymentMethod}
          </p>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Khách hàng",
      cell: (row) => (
        <div>
          <p className="text-sm">{row.customer.fullName}</p>
          <p className="text-xs text-muted-foreground">{row.customer.email}</p>
        </div>
      ),
    },
    {
      key: "total",
      header: "Tổng tiền",
      cell: (row) => (
        <span className="whitespace-nowrap font-semibold">
          {formatVnd(row.total)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái đơn",
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <StatusBadge status={row.status} />
          {row.latestPaymentStatus ? (
            <StatusBadge status={row.latestPaymentStatus} kind="payment" />
          ) : null}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Thời gian đặt",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Chi tiết",
      className: "text-right",
      cell: (row) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSelectedOrderId(row.id)}
        >
          <Eye className="size-3.5" />
          Xem
        </Button>
      ),
    },
  ];

  const detail = detailQuery.data;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quản lý đơn hàng</h1>
        <p className="text-sm text-muted-foreground">
          Theo dõi toàn bộ đơn hàng nhiều người bán, can thiệp hủy hoặc hoàn tất
          từng kiện hàng khi cần.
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
            placeholder="Tìm theo mã đơn hàng hoặc email khách..."
          />
        </div>
        <select
          aria-label="Lọc trạng thái đơn hàng"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as OrderStatus | "");
            setPage(1);
          }}
          className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="PENDING_PAYMENT">Chờ thanh toán</option>
          <option value="PROCESSING">Đang xử lý</option>
          <option value="COMPLETED">Hoàn tất</option>
          <option value="CANCELLED">Đã hủy</option>
        </select>
        <Button type="submit" size="sm">
          <Search className="size-3.5" />
          Tìm
        </Button>
      </form>

      <DataTable
        columns={columns}
        rows={ordersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={ordersQuery.isLoading}
        errorMessage={
          ordersQuery.error instanceof ApiError
            ? ordersQuery.error.message
            : ordersQuery.isError
              ? "Không tải được danh sách đơn hàng"
              : null
        }
        emptyMessage="Chưa có đơn hàng nào."
        meta={ordersQuery.data?.meta}
        onPageChange={setPage}
      />

      {/* Modal chi tiết đơn hàng */}
      <ActionDialog
        open={selectedOrderId !== null}
        title={detail ? `Đơn hàng ${detail.code}` : "Chi tiết đơn hàng"}
        description={
          detail
            ? `${detail.shippingName} · ${detail.shippingPhone} · ${detail.shippingAddress}`
            : undefined
        }
        onClose={() => setSelectedOrderId(null)}
        footer={
          <Button
            type="button"
            variant="outline"
            onClick={() => setSelectedOrderId(null)}
          >
            Đóng
          </Button>
        }
      >
        {detailQuery.isLoading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Đang tải chi tiết đơn hàng...
          </div>
        ) : !detail ? (
          <div className="py-6 text-center text-sm text-destructive">
            Không tải được chi tiết đơn hàng.
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3">
              <div className="flex items-center gap-2">
                <StatusBadge status={detail.status} />
                <Badge variant="outline">{detail.paymentMethod}</Badge>
              </div>
              <span className="font-semibold">
                Tổng cộng: {formatVnd(detail.total)}
              </span>
            </div>

            {detail.shopDiscount + detail.platformDiscount > 0 ? (
              <div className="space-y-1 rounded-lg border p-3 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Tạm tính + phí vận chuyển</span>
                  <span>{formatVnd(detail.subtotal + detail.shippingFee)}</span>
                </div>
                <OrderDiscountLines
                  vouchers={detail.vouchers}
                  shopDiscount={detail.shopDiscount}
                  platformDiscount={detail.platformDiscount}
                />
              </div>
            ) : null}

            <div className="space-y-3">
              {detail.sellerOrders.map((so) => (
                <div key={so.id} className="rounded-lg border p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{so.store.name}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {so.code}
                      </p>
                    </div>
                    <StatusBadge status={so.status} kind="package" />
                  </div>

                  <ul className="divide-y text-xs">
                    {so.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-1.5"
                      >
                        <span>
                          {item.productName} ({item.variantName}) ×{" "}
                          {item.quantity}
                        </span>
                        <span className="font-medium">
                          {formatVnd(item.lineTotal)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                    <span className="text-xs font-medium">
                      Tổng kiện: {formatVnd(so.total)}
                      {so.shopDiscount + so.platformDiscount > 0 ? (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          (shop giảm {formatVnd(so.shopDiscount)}, sàn giảm{" "}
                          {formatVnd(so.platformDiscount)})
                        </span>
                      ) : null}
                    </span>
                    <div className="flex gap-1.5">
                      {so.status === "PENDING" || so.status === "CONFIRMED" ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          onClick={() => {
                            setCancelReason("");
                            setCancelTarget(so);
                          }}
                        >
                          <XCircle className="size-3" />
                          Hủy kiện
                        </Button>
                      ) : null}
                      {so.status === "DELIVERED" ? (
                        <Button
                          type="button"
                          size="xs"
                          disabled={completeMutation.isPending}
                          onClick={() => completeMutation.mutate(so.id)}
                        >
                          <CheckCircle2 className="size-3" />
                          Hoàn tất thay khách
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </ActionDialog>

      {/* Modal nhập lý do hủy kiện hàng */}
      <ActionDialog
        open={cancelTarget !== null}
        title="Hủy kiện hàng"
        description={
          cancelTarget
            ? `Hủy kiện ${cancelTarget.code} của ${cancelTarget.store.name}? Tồn kho sẽ được hoàn lại tự động.`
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
                cancelMutation.isPending || cancelReason.trim().length < 2
              }
              onClick={() => {
                if (cancelTarget) {
                  cancelMutation.mutate({
                    id: cancelTarget.id,
                    reason: cancelReason.trim(),
                  });
                }
              }}
            >
              {cancelMutation.isPending ? "Đang hủy..." : "Xác nhận hủy"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label htmlFor="cancel-order-reason" className="text-sm font-medium">
            Lý do hủy <span className="text-destructive">*</span>
          </label>
          <textarea
            id="cancel-order-reason"
            rows={3}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Nhập lý do hủy kiện hàng..."
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
      </ActionDialog>
    </div>
  );
}
