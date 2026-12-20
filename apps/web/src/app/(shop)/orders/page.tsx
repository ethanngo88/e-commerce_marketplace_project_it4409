"use client";

import { useQuery } from "@tanstack/react-query";
import { Package } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { AccountShell } from "@/components/shop/account-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import type { OrderStatus, OrderSummary } from "@/types/shop";

const ORDER_TABS: Array<{ value: OrderStatus | "ALL"; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { value: "PROCESSING", label: "Đang xử lý" },
  { value: "COMPLETED", label: "Hoàn tất" },
  { value: "CANCELLED", label: "Đã hủy" },
];

function OrdersListContent() {
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "ALL">("ALL");
  const [page, setPage] = useState(1);

  const ordersQuery = useQuery({
    queryKey: ["orders", "list", { statusFilter, page }],
    queryFn: ({ signal }) =>
      api.getPage<OrderSummary>("/orders", {
        query: {
          status: statusFilter === "ALL" ? undefined : statusFilter,
          page,
          limit: 10,
        },
        signal,
      }),
  });

  const orders = ordersQuery.data?.data ?? [];
  const meta = ordersQuery.data?.meta;

  return (
    <Card>
      <CardHeader className="space-y-3">
        <CardTitle>Đơn hàng của tôi</CardTitle>
        <div className="flex flex-wrap gap-2">
          {ORDER_TABS.map((tab) => (
            <Badge
              key={tab.value}
              variant={statusFilter === tab.value ? "default" : "outline"}
              className="h-6 cursor-pointer px-3 py-1"
              asChild
            >
              <button
                type="button"
                aria-pressed={statusFilter === tab.value}
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                data-testid={`orders-tab-${tab.value}`}
              >
                {tab.label}
              </button>
            </Badge>
          ))}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {ordersQuery.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl bg-muted"
              />
            ))}
          </div>
        ) : ordersQuery.isError ? (
          <div
            className="flex flex-col items-center gap-3 py-12 text-center"
            data-testid="orders-error-state"
          >
            <p className="text-sm text-destructive">
              {ordersQuery.error instanceof ApiError
                ? ordersQuery.error.message
                : "Không thể tải danh sách đơn hàng lúc này."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void ordersQuery.refetch()}
            >
              Thử lại
            </Button>
          </div>
        ) : orders.length === 0 ? (
          <div
            className="flex flex-col items-center gap-3 py-12 text-center"
            data-testid="orders-empty-state"
          >
            <Package className="size-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              Bạn chưa có đơn hàng nào trong mục này.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link href="/products">Mua sắm ngay</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3" data-testid="orders-list">
            {orders.map((order) => (
              <div
                key={order.id}
                data-testid={`order-card-${order.code}`}
                className="flex flex-col justify-between gap-4 rounded-xl border p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{order.code}</span>
                    <StatusBadge status={order.status} />
                    {order.latestPaymentStatus ? (
                      <StatusBadge
                        status={order.latestPaymentStatus}
                        kind="payment"
                      />
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Ngày đặt: {formatDateTime(order.createdAt)} · Phương thức:{" "}
                    {order.paymentMethod} · {order.sellerOrderCount} cửa hàng
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="text-left sm:text-right">
                    <p className="text-xs text-muted-foreground">Tổng tiền</p>
                    <p className="text-base font-bold text-primary">
                      {formatVnd(order.total)}
                    </p>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={`/orders/${order.id}`}
                      data-testid={`order-detail-link-${order.code}`}
                    >
                      Chi tiết
                    </Link>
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

export default function OrdersPage() {
  return (
    <AccountShell>
      <OrdersListContent />
    </AccountShell>
  );
}
