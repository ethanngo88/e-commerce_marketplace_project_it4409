"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CreditCard,
  MapPin,
  RefreshCw,
  Star,
  Store,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { StartChatButton } from "@/components/chat/start-chat-button";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { AccountShell } from "@/components/shop/account-shell";
import { OrderDiscountLines } from "@/components/shop/order-discount-lines";
import { SafeImage } from "@/components/shop/safe-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import { packageAnchor } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import type {
  OrderDetail,
  OrderDetailItem,
  RetryPaymentResult,
  SellerOrderStatus,
} from "@/types/shop";

const STEPS: Array<{ status: SellerOrderStatus; label: string }> = [
  { status: "PENDING", label: "Chờ xác nhận" },
  { status: "CONFIRMED", label: "Đã xác nhận" },
  { status: "SHIPPING", label: "Đang giao" },
  { status: "DELIVERED", label: "Đã giao" },
  { status: "COMPLETED", label: "Hoàn tất" },
];

const STEP_INDEX: Record<SellerOrderStatus, number> = {
  PENDING: 0,
  CONFIRMED: 1,
  SHIPPING: 2,
  DELIVERED: 3,
  COMPLETED: 4,
  CANCELLED: -1,
};

function SellerOrderStepper({ status }: { status: SellerOrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
        <XCircle className="size-4 shrink-0" />
        Kiện hàng này đã bị hủy
      </div>
    );
  }

  const currentIdx = STEP_INDEX[status];

  return (
    <div className="grid grid-cols-5 gap-1 pt-1">
      {STEPS.map((step, idx) => {
        const done = idx <= currentIdx;
        return (
          <div key={step.status} className="flex flex-col items-center gap-1">
            <div className="flex w-full items-center">
              <div
                className={cn(
                  "h-0.5 flex-1",
                  idx === 0
                    ? "bg-transparent"
                    : idx <= currentIdx
                      ? "bg-primary"
                      : "bg-border",
                )}
              />
              <div
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  done
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5" /> : idx + 1}
              </div>
              <div
                className={cn(
                  "h-0.5 flex-1",
                  idx === STEPS.length - 1
                    ? "bg-transparent"
                    : idx < currentIdx
                      ? "bg-primary"
                      : "bg-border",
                )}
              />
            </div>
            <span
              className={cn(
                "text-center text-[11px] leading-tight",
                done ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {step.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function OrderDetailContent() {
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  const queryClient = useQueryClient();

  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<
    { type: "full" } | { type: "sellerOrder"; sellerOrderId: string; code: string } | null
  >(null);
  const [cancelReason, setCancelReason] = useState("");

  const [reviewItem, setReviewItem] = useState<OrderDetailItem | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);

  const orderQuery = useQuery({
    queryKey: ["orders", "detail", orderId],
    queryFn: ({ signal }) =>
      api.get<OrderDetail>(`/orders/${orderId}`, { signal }),
    enabled: Boolean(orderId),
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      if (!cancelTarget) throw new Error("No target");
      const reason = cancelReason.trim() || undefined;
      if (cancelTarget.type === "full") {
        return api.post<OrderDetail>(`/orders/${orderId}/cancel`, { reason });
      }
      return api.post<OrderDetail>(
        `/orders/${orderId}/seller-orders/${cancelTarget.sellerOrderId}/cancel`,
        { reason },
      );
    },
    onSuccess: (updated) => {
      setActionError(null);
      setCancelTarget(null);
      setCancelReason("");
      queryClient.setQueryData(["orders", "detail", orderId], updated);
      void queryClient.invalidateQueries({ queryKey: ["orders", "list"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError ? err.message : "Không thể hủy đơn hàng",
      );
      setCancelTarget(null);
    },
  });

  const confirmReceivedMutation = useMutation({
    mutationFn: (sellerOrderId: string) =>
      api.post<OrderDetail>(
        `/orders/${orderId}/seller-orders/${sellerOrderId}/confirm-received`,
      ),
    onSuccess: (updated) => {
      setActionError(null);
      queryClient.setQueryData(["orders", "detail", orderId], updated);
      void queryClient.invalidateQueries({ queryKey: ["orders", "list"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Không thể xác nhận đã nhận hàng",
      );
    },
  });

  const retryPaymentMutation = useMutation({
    mutationFn: () =>
      api.post<RetryPaymentResult>(`/payments/order/${orderId}/retry`),
    onSuccess: (res) => {
      if (res.paymentUrl) {
        window.location.href = res.paymentUrl;
      }
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Không thể tạo liên kết thanh toán lại",
      );
    },
  });

  const submitReviewMutation = useMutation({
    mutationFn: (payload: {
      orderItemId: string;
      rating: number;
      comment?: string;
    }) => api.post("/reviews", payload),
    onSuccess: () => {
      setReviewItem(null);
      setReviewComment("");
      setReviewRating(5);
      setReviewError(null);
      void queryClient.invalidateQueries({
        queryKey: ["orders", "detail", orderId],
      });
      void queryClient.invalidateQueries({ queryKey: ["reviews", "me"] });
    },
    onError: (err) => {
      setReviewError(
        err instanceof ApiError ? err.message : "Không thể gửi đánh giá",
      );
    },
  });

  // Mở từ một thông báo về kiện hàng: cuộn tới kiện đó sau khi dữ liệu tải xong.
  const loadedOrderId = orderQuery.data?.id;
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (loadedOrderId && anchor) {
      document.getElementById(anchor)?.scrollIntoView();
    }
  }, [loadedOrderId]);

  function handleReviewSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reviewItem) return;
    setReviewError(null);
    submitReviewMutation.mutate({
      orderItemId: reviewItem.id,
      rating: reviewRating,
      comment: reviewComment.trim() || undefined,
    });
  }

  if (orderQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    return (
      <Card>
        <CardContent className="space-y-3 py-12 text-center">
          <p className="text-sm text-destructive">
            {orderQuery.error instanceof ApiError
              ? orderQuery.error.message
              : "Không tìm thấy đơn hàng"}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/orders">Quay lại danh sách đơn hàng</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const order = orderQuery.data;
  const canCancelFullOrder =
    (order.status === "PENDING_PAYMENT" || order.status === "PROCESSING") &&
    order.sellerOrders.every((so) => so.status === "PENDING");

  // COD: khách chỉ trả tiền các kiện được giao, không trả kiện đã hủy.
  const cancelledTotal = order.sellerOrders
    .filter((so) => so.status === "CANCELLED")
    .reduce((sum, so) => sum + so.total, 0);

  const canRetryPayment =
    order.paymentMethod === "VNPAY" && order.status === "PENDING_PAYMENT";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/orders">
            <ArrowLeft className="size-4" />
            Danh sách đơn hàng
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {canRetryPayment ? (
            <Button
              type="button"
              size="sm"
              disabled={retryPaymentMutation.isPending}
              onClick={() => retryPaymentMutation.mutate()}
              data-testid="order-retry-payment-button"
            >
              <RefreshCw className="size-4" />
              Thanh toán lại VNPay
            </Button>
          ) : null}

          {canCancelFullOrder ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                setCancelReason("");
                setCancelTarget({ type: "full" });
              }}
              data-testid="order-cancel-full-button"
            >
              Hủy toàn bộ đơn
            </Button>
          ) : null}
        </div>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle data-testid="order-detail-code">
                Đơn hàng {order.code}
              </CardTitle>
              <StatusBadge status={order.status} />
            </div>
            <p className="text-xs text-muted-foreground">
              Đặt lúc {formatDateTime(order.createdAt)}
            </p>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs text-muted-foreground">Tổng thanh toán</p>
            <p className="text-xl font-bold text-primary">
              {formatVnd(order.total)}
            </p>
          </div>
        </CardHeader>

        <CardContent className="grid gap-6 pt-4 md:grid-cols-2">
          <div className="space-y-1.5 text-sm">
            <p className="flex items-center gap-1.5 font-semibold">
              <MapPin className="size-4 text-primary" />
              Thông tin nhận hàng
            </p>
            <p className="font-medium">
              {order.shipping.name} · {order.shipping.phone}
            </p>
            <p className="text-muted-foreground">{order.shipping.address}</p>
            {order.note ? (
              <p className="text-xs text-muted-foreground">
                Ghi chú: {order.note}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5 text-sm">
            <p className="flex items-center gap-1.5 font-semibold">
              <CreditCard className="size-4 text-primary" />
              Thanh toán & Chi phí
            </p>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Phương thức:</span>
              <span className="font-medium">{order.paymentMethod}</span>
              {order.payment ? (
                <StatusBadge status={order.payment.status} kind="payment" />
              ) : null}
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Tạm tính</span>
              <span>{formatVnd(order.subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Phí vận chuyển</span>
              <span>{formatVnd(order.shippingFee)}</span>
            </div>
            <OrderDiscountLines
              vouchers={order.vouchers}
              shopDiscount={order.shopDiscount}
              platformDiscount={order.platformDiscount}
            />
            {order.paymentMethod === "COD" &&
            cancelledTotal > 0 &&
            cancelledTotal < order.total ? (
              <div className="space-y-1" data-testid="order-cod-due">
                <div className="flex justify-between text-muted-foreground">
                  <span>Kiện đã hủy</span>
                  <span>−{formatVnd(cancelledTotal)}</span>
                </div>
                <div className="flex justify-between font-medium">
                  <span>
                    {order.payment?.status === "PAID"
                      ? "Đã trả khi nhận hàng"
                      : "Cần trả khi nhận hàng"}
                  </span>
                  <span>{formatVnd(order.total - cancelledTotal)}</span>
                </div>
              </div>
            ) : null}
            {order.payment?.status === "PENDING" && order.payment.expiresAt ? (
              <p className="text-xs text-amber-700">
                Hạn thanh toán: {formatDateTime(order.payment.expiresAt)}
              </p>
            ) : null}
            {order.refund ? (
              <div
                className="space-y-0.5 rounded-lg bg-muted/50 px-3 py-2 text-xs"
                data-testid="order-refund"
              >
                {order.refund.pendingAmount > 0 ? (
                  <p className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Đang chờ hoàn</span>
                    <span className="font-medium">
                      {formatVnd(order.refund.pendingAmount)}
                    </span>
                  </p>
                ) : null}
                {order.refund.refundedAmount > 0 ? (
                  <p className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Đã hoàn</span>
                    <span className="font-medium">
                      {formatVnd(order.refund.refundedAmount)}
                    </span>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {order.sellerOrders.map((so) => {
          const canCancelSellerOrder =
            order.status === "PROCESSING" && so.status === "PENDING";
          const canConfirmReceived = so.status === "DELIVERED";
          const canReviewItems =
            so.status === "DELIVERED" || so.status === "COMPLETED";

          return (
            <Card
              key={so.id}
              id={packageAnchor(so.id)}
              // Chừa chỗ cho header dính trên đầu khi thông báo cuộn tới kiện này.
              className="scroll-mt-24"
              data-testid={`seller-order-card-${so.code}`}
            >
              <CardHeader className="space-y-3 border-b pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Store className="size-4 text-muted-foreground" />
                    <Link
                      href={`/stores/${so.store.slug}`}
                      className="font-semibold hover:text-primary hover:underline"
                    >
                      {so.store.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      ({so.code})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StartChatButton
                      storeId={so.store.id}
                      orderId={order.id}
                      label="Chat với shop"
                      size="sm"
                    />
                    <StatusBadge status={so.status} kind="package" />
                  </div>
                </div>

                <SellerOrderStepper status={so.status} />

                {so.status === "CANCELLED" && so.cancelReason ? (
                  <p className="text-xs text-muted-foreground">
                    Lý do hủy: {so.cancelReason}
                  </p>
                ) : null}
              </CardHeader>

              <CardContent className="space-y-4 pt-4">
                <div className="divide-y">
                  {so.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative size-14 shrink-0 overflow-hidden rounded-md border bg-muted">
                          <SafeImage
                            src={item.imageUrl}
                            alt={item.productName}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {item.productName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.variantName} · SKU: {item.sku} · SL:{" "}
                            {item.quantity} × {formatVnd(item.unitPrice)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <span className="text-sm font-semibold">
                          {formatVnd(item.lineTotal)}
                        </span>
                        {canReviewItems ? (
                          item.reviewed ? (
                            <Badge variant="secondary">Đã đánh giá</Badge>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => {
                                setReviewItem(item);
                                setReviewRating(5);
                                setReviewComment("");
                                setReviewError(null);
                              }}
                              data-testid={`write-review-${item.id}`}
                            >
                              <Star className="size-3.5" />
                              Đánh giá
                            </Button>
                          )
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                  <div className="text-xs text-muted-foreground">
                    Tạm tính: {formatVnd(so.subtotal)} · Phí ship:{" "}
                    {formatVnd(so.shippingFee)} ·{" "}
                    {so.shopDiscount + so.platformDiscount > 0
                      ? `Giảm: −${formatVnd(so.shopDiscount + so.platformDiscount)} · `
                      : null}
                    <strong className="text-sm text-foreground">
                      Tổng kiện: {formatVnd(so.total)}
                    </strong>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canCancelSellerOrder ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => {
                          setCancelReason("");
                          setCancelTarget({
                            type: "sellerOrder",
                            sellerOrderId: so.id,
                            code: so.code,
                          });
                        }}
                        data-testid={`cancel-seller-order-${so.id}`}
                      >
                        Hủy kiện hàng
                      </Button>
                    ) : null}

                    {canConfirmReceived ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={confirmReceivedMutation.isPending}
                        onClick={() => confirmReceivedMutation.mutate(so.id)}
                        data-testid={`confirm-received-${so.id}`}
                      >
                        Đã nhận được hàng
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <ActionDialog
        open={Boolean(cancelTarget)}
        title={
          cancelTarget?.type === "full"
            ? `Hủy toàn bộ đơn hàng ${order.code}`
            : `Hủy kiện hàng ${cancelTarget?.code ?? ""}`
        }
        description="Số lượng sản phẩm trong kho sẽ được hoàn lại tự động."
        onClose={() => setCancelTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCancelTarget(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
              data-testid="confirm-cancel-order-button"
            >
              {cancelMutation.isPending ? "Đang hủy..." : "Xác nhận hủy"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label htmlFor="cancel-reason" className="text-sm font-medium">
            Lý do hủy (tùy chọn)
          </label>
          <textarea
            id="cancel-reason"
            rows={3}
            maxLength={500}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Ví dụ: Đổi ý, đặt nhầm phân loại..."
            className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
          />
        </div>
      </ActionDialog>

      <ActionDialog
        open={Boolean(reviewItem)}
        title="Đánh giá sản phẩm"
        description={
          reviewItem
            ? `${reviewItem.productName} (${reviewItem.variantName})`
            : undefined
        }
        onClose={() => setReviewItem(null)}
      >
        <form onSubmit={handleReviewSubmit} className="space-y-4">
          {reviewError ? (
            <p className="text-xs text-destructive">{reviewError}</p>
          ) : null}
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Chất lượng sản phẩm</p>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setReviewRating(star)}
                  className="p-1"
                  data-testid={`review-star-${star}`}
                >
                  <Star
                    className={cn(
                      "size-6",
                      star <= reviewRating
                        ? "fill-amber-400 text-amber-400"
                        : "text-muted-foreground/30",
                    )}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="review-comment" className="text-sm font-medium">
              Nhận xét (tùy chọn)
            </label>
            <textarea
              id="review-comment"
              rows={3}
              maxLength={1000}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Chia sẻ trải nghiệm của bạn về sản phẩm..."
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
              data-testid="review-comment-input"
            />
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setReviewItem(null)}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={submitReviewMutation.isPending}
              data-testid="review-submit-button"
            >
              {submitReviewMutation.isPending ? "Đang gửi..." : "Gửi đánh giá"}
            </Button>
          </div>
        </form>
      </ActionDialog>
    </div>
  );
}

export default function OrderDetailPage() {
  return (
    <AccountShell>
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <OrderDetailContent />
      </Suspense>
    </AccountShell>
  );
}
