"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Package,
  PackageCheck,
  Truck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import type { SellerOrder } from "@/types/seller";

function SellerOrderDetailContent() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const orderQuery = useQuery({
    queryKey: ["seller", "orders", "detail", id],
    queryFn: ({ signal }) =>
      api.get<SellerOrder>(`/seller/orders/${id}`, { signal }),
    enabled: Boolean(id),
  });

  const statusMutation = useMutation({
    mutationFn: ({
      nextStatus,
      reason,
    }: {
      nextStatus: "CONFIRMED" | "SHIPPING" | "DELIVERED" | "CANCELLED";
      reason?: string;
    }) =>
      api.patch<SellerOrder>(`/seller/orders/${id}/status`, {
        status: nextStatus,
        ...(reason ? { reason } : {}),
      }),
    onSuccess: (updated) => {
      setCancelOpen(false);
      setCancelReason("");
      queryClient.setQueryData(["seller", "orders", "detail", id], updated);
      setFeedback({
        type: "success",
        text: "Đã cập nhật trạng thái kiện hàng.",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller", "orders"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "inventory"] });
    },
    onError: (err) => {
      setCancelOpen(false);
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật trạng thái kiện hàng.",
      });
      void queryClient.invalidateQueries({
        queryKey: ["seller", "orders", "detail", id],
      });
    },
  });

  if (orderQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 animate-pulse rounded bg-muted" />
        <div className="h-44 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-destructive">
            {orderQuery.error instanceof ApiError
              ? orderQuery.error.message
              : "Không tìm thấy kiện hàng."}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/seller/orders">← Quay lại danh sách đơn hàng</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const order = orderQuery.data;

  const timelineSteps = [
    { label: "Tạo đơn", at: order.createdAt, done: true },
    {
      label: "Xác nhận",
      at: order.confirmedAt,
      done: Boolean(order.confirmedAt),
    },
    {
      label: "Đang giao",
      at: order.shippedAt,
      done: Boolean(order.shippedAt),
    },
    {
      label: "Đã giao",
      at: order.deliveredAt,
      done: Boolean(order.deliveredAt),
    },
    {
      label: "Hoàn tất",
      at: order.completedAt,
      done: Boolean(order.completedAt),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link href="/seller/orders">
              <ArrowLeft className="size-3.5" />
              Danh sách
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-xl font-bold tracking-tight">
                {order.code}
              </h1>
              <StatusBadge status={order.status} kind="package" />
              <Badge variant="outline">{order.paymentMethod}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Mã đơn gốc: {order.orderCode} · Tạo lúc{" "}
              {formatDateTime(order.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {order.status === "PENDING" ? (
            <>
              <Button
                type="button"
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({ nextStatus: "CONFIRMED" })
                }
                data-testid="detail-confirm-order-btn"
              >
                <CheckCircle2 className="size-4" />
                Xác nhận đơn
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setCancelReason("");
                  setCancelOpen(true);
                }}
                data-testid="detail-cancel-order-btn"
              >
                <XCircle className="size-4" />
                Hủy kiện hàng
              </Button>
            </>
          ) : null}

          {order.status === "CONFIRMED" ? (
            <>
              <Button
                type="button"
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({ nextStatus: "SHIPPING" })
                }
                data-testid="detail-ship-order-btn"
              >
                <Truck className="size-4" />
                Bàn giao vận chuyển
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setCancelReason("");
                  setCancelOpen(true);
                }}
                data-testid="detail-cancel-order-btn"
              >
                <XCircle className="size-4" />
                Hủy kiện hàng
              </Button>
            </>
          ) : null}

          {order.status === "SHIPPING" ? (
            <Button
              type="button"
              disabled={statusMutation.isPending}
              onClick={() => statusMutation.mutate({ nextStatus: "DELIVERED" })}
              data-testid="detail-deliver-order-btn"
            >
              <PackageCheck className="size-4" />
              Xác nhận đã giao hàng
            </Button>
          ) : null}
        </div>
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

      {order.status === "CANCELLED" ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-medium">
            Kiện hàng đã hủy lúc {formatDateTime(order.cancelledAt)}
          </p>
          {order.cancelReason ? (
            <p className="mt-1">Lý do: {order.cancelReason}</p>
          ) : null}
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Tiến trình xử lý</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-5">
              {timelineSteps.map((step) => (
                <div
                  key={step.label}
                  className={
                    step.done
                      ? "rounded-lg border border-primary/30 bg-primary/5 p-3"
                      : "rounded-lg border border-dashed p-3 opacity-60"
                  }
                >
                  <p className="text-xs font-semibold">{step.label}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {step.at ? formatDateTime(step.at) : "Chưa thực hiện"}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Sản phẩm trong kiện hàng</CardTitle>
            <CardDescription>
              {order.items.length} mặt hàng · Chỉ hiển thị sản phẩm thuộc cửa
              hàng của bạn.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="divide-y">
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.imageUrl}
                        alt={item.productName}
                        className="size-12 shrink-0 rounded-lg border object-cover"
                      />
                    ) : (
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                        <Package className="size-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.variantName} · SKU: {item.sku}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatVnd(item.unitPrice)} × {item.quantity}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold">
                    {formatVnd(item.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="space-y-1.5 border-t pt-3 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Tiền hàng</span>
                <span>{formatVnd(order.subtotal)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Phí vận chuyển</span>
                <span>{formatVnd(order.shippingFee)}</span>
              </div>
              {order.shopDiscount > 0 ? (
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    Voucher của shop
                    {order.shopVoucherCode ? ` (${order.shopVoucherCode})` : ""}
                  </span>
                  <span>−{formatVnd(order.shopDiscount)}</span>
                </div>
              ) : null}
              {order.platformDiscount > 0 ? (
                <div className="flex justify-between text-muted-foreground">
                  <span>Mã giảm giá của sàn</span>
                  <span>−{formatVnd(order.platformDiscount)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-base font-bold">
                <span>Khách thanh toán</span>
                <span>{formatVnd(order.total)}</span>
              </div>
              {order.platformDiscount > 0 ? (
                <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                  <span>Shop nhận (gồm phần sàn tài trợ)</span>
                  <span>{formatVnd(order.total + order.platformDiscount)}</span>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Thông tin giao hàng</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Người nhận</p>
              <p className="font-medium">{order.shipping.name}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Số điện thoại</p>
              <p>{order.shipping.phone}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Địa chỉ giao</p>
              <p className="whitespace-pre-line">{order.shipping.address}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Ghi chú của khách</p>
              <p className="text-muted-foreground">
                {order.note || "Không có ghi chú"}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <ActionDialog
        open={cancelOpen}
        title="Hủy kiện hàng"
        description={`Xác nhận hủy kiện ${order.code}? Tồn kho sẽ được hoàn lại tự động.`}
        onClose={() => setCancelOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelOpen(false)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                statusMutation.isPending || cancelReason.trim().length < 2
              }
              onClick={() =>
                statusMutation.mutate({
                  nextStatus: "CANCELLED",
                  reason: cancelReason.trim(),
                })
              }
              data-testid="detail-cancel-order-confirm"
            >
              {statusMutation.isPending ? "Đang hủy..." : "Xác nhận hủy"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label
            htmlFor="detail-cancel-reason"
            className="text-sm font-medium"
          >
            Lý do hủy <span className="text-destructive">*</span>
          </label>
          <textarea
            id="detail-cancel-reason"
            rows={3}
            maxLength={500}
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

export default function SellerOrderDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded bg-muted" />
          <div className="h-44 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <SellerOrderDetailContent />
    </Suspense>
  );
}
