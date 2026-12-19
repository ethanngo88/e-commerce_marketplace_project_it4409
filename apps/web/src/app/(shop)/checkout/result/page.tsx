"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import type {
  OrderDetail,
  RetryPaymentResult,
  VnpayReturnResult,
} from "@/types/shop";

function CheckoutResultContent() {
  const searchParams = useSearchParams();
  const { status: authStatus, isAuthenticated } = useAuth();
  const [pollAttempts, setPollAttempts] = useState(0);
  const [retryError, setRetryError] = useState<string | null>(null);

  const queryString = searchParams.toString();

  const returnQuery = useQuery({
    queryKey: ["payments", "vnpay", "return", queryString],
    queryFn: ({ signal }) =>
      api.get<VnpayReturnResult>(
        queryString ? `/payments/vnpay/return?${queryString}` : "/payments/vnpay/return",
        { signal },
      ),
    enabled: Boolean(queryString),
    retry: false,
  });

  const orderId = returnQuery.data?.orderId ?? "";

  const orderQuery = useQuery({
    queryKey: ["orders", "detail", orderId],
    queryFn: ({ signal }) =>
      api.get<OrderDetail>(`/orders/${orderId}`, { signal }),
    enabled: Boolean(orderId) && isAuthenticated,
    retry: false,
  });

  const order = orderQuery.data;

  // Poll GET /api/orders/:id mỗi 2 giây, tối đa 5 lần khi IPN chưa kịp tới (UC-09 5a)
  useEffect(() => {
    if (
      !returnQuery.data?.success ||
      !isAuthenticated ||
      !orderId ||
      !order ||
      order.status !== "PENDING_PAYMENT" ||
      pollAttempts >= 5
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      setPollAttempts((n) => n + 1);
      void orderQuery.refetch();
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [returnQuery.data?.success, isAuthenticated, orderId, order, pollAttempts, orderQuery]);

  const retryMutation = useMutation({
    mutationFn: () =>
      api.post<RetryPaymentResult>(`/payments/order/${orderId}/retry`),
    onSuccess: (res) => {
      setRetryError(null);
      if (res.paymentUrl) {
        window.location.href = res.paymentUrl;
      }
    },
    onError: (err) => {
      setRetryError(
        err instanceof ApiError
          ? err.message
          : "Không thể tạo liên kết thanh toán lại",
      );
    },
  });

  if (!queryString) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="space-y-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            Thiếu thông tin giao dịch thanh toán.
          </p>
          <Button asChild>
            <Link href="/orders">Xem đơn hàng của tôi</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (returnQuery.isLoading) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Đang kiểm tra kết quả giao dịch...
        </CardContent>
      </Card>
    );
  }

  if (returnQuery.isError) {
    return (
      <Card className="mx-auto max-w-lg" data-testid="checkout-result-error">
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <XCircle className="size-12 text-destructive" />
          <div className="space-y-1">
            <h1 className="text-xl font-bold">Xác thực thanh toán thất bại</h1>
            <p className="text-sm text-muted-foreground">
              {returnQuery.error instanceof ApiError
                ? returnQuery.error.message
                : "Chữ ký giao dịch không hợp lệ hoặc giao dịch không tồn tại."}
            </p>
          </div>
          <Button asChild>
            <Link href="/orders">Về danh sách đơn hàng</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const returnData = returnQuery.data;
  if (!returnData) return null;

  const isConfirmedPaid =
    order?.status === "PROCESSING" ||
    order?.status === "COMPLETED" ||
    order?.payment?.status === "PAID";

  const isPollingPending =
    returnData.success &&
    isAuthenticated &&
    order?.status === "PENDING_PAYMENT" &&
    pollAttempts < 5;

  const canRetry =
    Boolean(order) &&
    order?.status === "PENDING_PAYMENT" &&
    order?.paymentMethod === "VNPAY" &&
    (!returnData.success || pollAttempts >= 5);

  return (
    <Card className="mx-auto max-w-lg" data-testid="checkout-result-card">
      <CardHeader className="items-center text-center">
        {isConfirmedPaid ? (
          <CheckCircle2 className="size-14 text-emerald-600" />
        ) : isPollingPending ? (
          <Clock className="size-14 animate-pulse text-amber-500" />
        ) : returnData.success ? (
          <CheckCircle2 className="size-14 text-emerald-600" />
        ) : (
          <XCircle className="size-14 text-destructive" />
        )}
        <CardTitle className="mt-2 text-2xl">
          {isConfirmedPaid
            ? "Thanh toán thành công"
            : isPollingPending
              ? "Đang xác nhận thanh toán..."
              : returnData.success
                ? "Đã tiếp nhận thanh toán"
                : "Thanh toán chưa thành công"}
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-5 text-center">
        <div className="space-y-2 rounded-xl bg-muted/50 p-4 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Mã đơn hàng</span>
            <span className="font-semibold">{returnData.orderCode}</span>
          </div>
          {order ? (
            <>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tổng tiền</span>
                <span className="font-semibold text-primary">
                  {formatVnd(order.total)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Trạng thái đơn</span>
                <StatusBadge status={order.status} />
              </div>
            </>
          ) : null}
        </div>

        {isPollingPending ? (
          <p className="text-xs text-muted-foreground">
            Hệ thống đang chờ xác nhận từ cổng VNPay ({pollAttempts + 1}/5)...
          </p>
        ) : null}

        {!isConfirmedPaid && returnData.message ? (
          <p
            className="text-sm text-muted-foreground"
            data-testid="checkout-result-reason"
          >
            Lý do: {returnData.message}.
          </p>
        ) : null}

        {order?.refund && order.refund.pendingAmount > 0 ? (
          <p className="text-sm text-amber-700">
            Khoản {formatVnd(order.refund.pendingAmount)} bạn vừa trả sẽ được
            hoàn lại, vì đơn hàng đã kết thúc hoặc đã được thanh toán trước đó.
          </p>
        ) : null}

        {retryError ? (
          <p className="text-xs text-destructive">{retryError}</p>
        ) : null}

        <div className="flex flex-wrap justify-center gap-3">
          {canRetry ? (
            <Button
              type="button"
              disabled={retryMutation.isPending}
              onClick={() => retryMutation.mutate()}
              data-testid="checkout-retry-payment-button"
            >
              <RefreshCw className="size-4" />
              {retryMutation.isPending
                ? "Đang chuyển hướng..."
                : "Thanh toán lại"}
            </Button>
          ) : null}

          {authStatus === "authenticated" ? (
            <Button asChild variant={canRetry ? "outline" : "default"}>
              <Link href={`/orders/${returnData.orderId}`}>
                Xem chi tiết đơn hàng
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link
                href={`/login?redirect=${encodeURIComponent(`/orders/${returnData.orderId}`)}`}
              >
                Đăng nhập để xem đơn hàng
              </Link>
            </Button>
          )}

          <Button asChild variant="ghost">
            <Link href="/products">Tiếp tục mua sắm</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function CheckoutResultPage() {
  return (
    <Suspense
      fallback={
        <Card className="mx-auto max-w-lg p-6">
          <div className="h-64 animate-pulse rounded-lg bg-muted" />
        </Card>
      }
    >
      <CheckoutResultContent />
    </Suspense>
  );
}
