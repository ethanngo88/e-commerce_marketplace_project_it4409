"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, SearchCheck, Undo2 } from "lucide-react";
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
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import type {
  AdminPaymentItem,
  AdminRefund,
  PaymentStatus,
} from "@/types/admin";

const PAYMENT_FILTERS: Array<{ value: PaymentStatus | ""; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "REFUND_PENDING", label: "Chờ hoàn tiền" },
  { value: "PAID", label: "Đã thanh toán" },
  { value: "PENDING", label: "Đang chờ" },
  { value: "REFUNDED", label: "Đã hoàn tiền" },
  { value: "FAILED", label: "Thất bại" },
];

type RefundAction = "vnpay" | "manual" | "refunded" | "not-refunded";

/** Yêu cầu hoàn đã gửi sang VNPay nhưng chưa rõ kết quả, Admin phải tra cứu. */
function unresolvedRefund(payment: AdminPaymentItem): AdminRefund | undefined {
  return payment.refunds.find((refund) => refund.status === "PENDING");
}

function sendRefund(
  payment: AdminPaymentItem,
  action: RefundAction,
  note: string,
): Promise<AdminPaymentItem> {
  const body = note ? { note } : {};
  switch (action) {
    case "vnpay":
      return api.post(`/admin/payments/${payment.id}/refund/vnpay`, body);
    case "manual":
      return api.patch(`/admin/payments/${payment.id}/refund`, body);
    default:
      return api.patch(
        `/admin/payments/${payment.id}/refunds/${unresolvedRefund(payment)?.id}`,
        { ...body, succeeded: action === "refunded" },
      );
  }
}

/** VNPay có thể từ chối hoặc chưa trả kết quả dù API trả 200. */
function describeRefundResult(
  payment: AdminPaymentItem,
  action: RefundAction,
): { type: "success" | "warning" | "error"; text: string } {
  const latest = payment.refunds[0];
  if (action === "not-refunded") {
    return {
      type: "success",
      text: `Đã ghi nhận VNPay chưa hoàn tiền cho đơn ${payment.orderCode}. Bạn có thể hoàn lại.`,
    };
  }
  if (action === "vnpay" && latest?.status === "FAILED") {
    return {
      type: "error",
      text: `Chưa hoàn được tiền cho đơn ${payment.orderCode}: ${latest.message ?? "không rõ lý do"}`,
    };
  }
  if (action === "vnpay" && latest?.status === "PENDING") {
    return {
      type: "warning",
      text: `Chưa rõ VNPay đã hoàn tiền cho đơn ${payment.orderCode} hay chưa. Hãy tra cứu trên cổng VNPay rồi bấm "Kết luận".`,
    };
  }
  return {
    type: "success",
    text: `Đã hoàn ${formatVnd(latest?.amount ?? payment.refundedAmount)} cho đơn ${payment.orderCode}.`,
  };
}

const FEEDBACK_CLASS = {
  success:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300",
  warning:
    "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
};

function AdminPaymentsContent({ initialQ }: { initialQ: string }) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState(initialQ);
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState<PaymentStatus | "">("");
  const [page, setPage] = useState(1);
  const [refundTarget, setRefundTarget] = useState<AdminPaymentItem | null>(
    null,
  );
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{
    type: keyof typeof FEEDBACK_CLASS;
    text: string;
  } | null>(null);

  const paymentsQuery = useQuery({
    queryKey: ["admin", "payments", { q, status, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminPaymentItem>("/admin/payments", {
        query: {
          q: q || undefined,
          status: status || undefined,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const refundMutation = useMutation({
    mutationFn: (input: {
      payment: AdminPaymentItem;
      action: RefundAction;
      note: string;
    }) => sendRefund(input.payment, input.action, input.note),
    onSuccess: (payment, { action }) => {
      setFeedback(describeRefundResult(payment, action));
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: errorMessage(err, "Không thể hoàn tiền"),
      });
    },
    onSettled: () => {
      setRefundTarget(null);
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["admin", "payments"] });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  const submitRefund = (action: RefundAction) => {
    if (refundTarget) {
      refundMutation.mutate({
        payment: refundTarget,
        action,
        note: note.trim(),
      });
    }
  };

  const pendingRefund = refundTarget ? unresolvedRefund(refundTarget) : undefined;

  const columns: DataTableColumn<AdminPaymentItem>[] = [
    {
      key: "orderCode",
      header: "Mã đơn hàng",
      cell: (row) => (
        <div>
          <p className="font-mono text-xs font-semibold">{row.orderCode}</p>
          {row.providerTxnId ? (
            <p className="font-mono text-[11px] text-muted-foreground">
              GD: {row.providerTxnId}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "method",
      header: "Phương thức",
      cell: (row) => <Badge variant="outline">{row.method}</Badge>,
    },
    {
      key: "amount",
      header: "Số tiền",
      cell: (row) => (
        <div className="whitespace-nowrap">
          <span className="font-semibold">{formatVnd(row.amount)}</span>
          {row.outstandingAmount > 0 ? (
            <span className="block text-xs text-amber-700 dark:text-amber-400">
              Cần hoàn {formatVnd(row.outstandingAmount)}
            </span>
          ) : null}
          {row.refundedAmount > 0 ? (
            <span className="block text-xs text-muted-foreground">
              Đã hoàn {formatVnd(row.refundedAmount)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => {
        const latest = row.refunds[0];
        return (
          <div className="space-y-1">
            <StatusBadge status={row.status} kind="payment" />
            {row.status === "REFUND_PENDING" &&
            latest &&
            latest.status !== "SUCCEEDED" ? (
              <p
                className={`max-w-64 text-xs ${
                  latest.status === "FAILED"
                    ? "text-destructive"
                    : "text-amber-700 dark:text-amber-400"
                }`}
              >
                {latest.message}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "createdAt",
      header: "Thời gian",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {formatDateTime(row.paidAt ?? row.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      className: "text-right",
      cell: (row) =>
        row.status === "REFUND_PENDING" ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setNote("");
              setRefundTarget(row);
            }}
          >
            {unresolvedRefund(row) ? (
              <>
                <SearchCheck className="size-3.5" />
                Kết luận
              </>
            ) : (
              <>
                <Undo2 className="size-3.5" />
                Hoàn tiền
              </>
            )}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Quản lý thanh toán & hoàn tiền
        </h1>
        <p className="text-sm text-muted-foreground">
          Theo dõi giao dịch COD/VNPay và hoàn tiền cho các kiện hàng đã hủy.
        </p>
      </div>

      {feedback ? (
        <div
          role="status"
          data-testid="refund-feedback"
          className={`rounded-lg border px-4 py-2.5 text-sm ${FEEDBACK_CLASS[feedback.type]}`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit flex-wrap gap-1 rounded-lg border bg-card p-1">
          {PAYMENT_FILTERS.map((item) => (
            <Button
              key={item.value || "all"}
              type="button"
              size="sm"
              variant={status === item.value ? "default" : "ghost"}
              onClick={() => {
                setStatus(item.value);
                setPage(1);
              }}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã đơn hàng..."
            className="w-60"
          />
          <Button type="submit" size="sm">
            <Search className="size-3.5" />
            Tìm
          </Button>
        </form>
      </div>

      <DataTable
        columns={columns}
        rows={paymentsQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={paymentsQuery.isLoading}
        errorMessage={
          paymentsQuery.isError ? errorMessage(paymentsQuery.error, "Không tải được danh sách thanh toán") : null
        }
        emptyMessage="Không có giao dịch thanh toán nào trong mục này."
        meta={paymentsQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={refundTarget !== null}
        title={pendingRefund ? "Kết luận yêu cầu hoàn tiền" : "Hoàn tiền"}
        description={
          !refundTarget
            ? undefined
            : pendingRefund
              ? `Đã gửi yêu cầu hoàn ${formatVnd(pendingRefund.amount)} cho đơn ${refundTarget.orderCode} lúc ${formatDateTime(pendingRefund.createdAt)} nhưng chưa rõ kết quả. Tra cứu giao dịch trên cổng VNPay trước khi chọn, để không hoàn hai lần.`
              : `Hoàn ${formatVnd(refundTarget.outstandingAmount)} cho đơn ${refundTarget.orderCode}.${
                  refundTarget.method === "VNPAY"
                    ? " Hoàn qua VNPay thì tiền về thẻ khách đã dùng để thanh toán; chọn hoàn thủ công nếu bạn đã tự chuyển khoản."
                    : " Chỉ xác nhận sau khi bạn đã chuyển khoản cho khách."
                }`
        }
        onClose={() => setRefundTarget(null)}
        footer={
          pendingRefund ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={refundMutation.isPending}
                onClick={() => submitRefund("not-refunded")}
              >
                Chưa hoàn
              </Button>
              <Button
                type="button"
                disabled={refundMutation.isPending}
                onClick={() => submitRefund("refunded")}
              >
                VNPay đã hoàn
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant={
                  refundTarget?.method === "VNPAY" ? "outline" : "default"
                }
                disabled={refundMutation.isPending}
                onClick={() => submitRefund("manual")}
                data-testid="refund-manual-button"
              >
                Đã hoàn thủ công
              </Button>
              {refundTarget?.method === "VNPAY" ? (
                <Button
                  type="button"
                  disabled={refundMutation.isPending}
                  onClick={() => submitRefund("vnpay")}
                  data-testid="refund-vnpay-button"
                >
                  {refundMutation.isPending
                    ? "Đang gửi..."
                    : "Hoàn qua VNPay"}
                </Button>
              ) : null}
            </>
          )
        }
      >
        <div className="space-y-1.5">
          <label htmlFor="refund-note" className="text-sm font-medium">
            Ghi chú (tùy chọn)
          </label>
          <textarea
            id="refund-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ví dụ: Mã chuyển khoản ngân hàng..."
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
      </ActionDialog>
    </div>
  );
}

/** `key`: bấm thông báo khác khi đang ở sẵn trang này thì bộ lọc phải đổi theo. */
function AdminPaymentsFromUrl() {
  const q = useSearchParams().get("q") ?? "";
  return <AdminPaymentsContent key={q} initialQ={q} />;
}

export default function AdminPaymentsPage() {
  return (
    <Suspense fallback={null}>
      <AdminPaymentsFromUrl />
    </Suspense>
  );
}
