"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import type { AdminPaymentItem, PaymentStatus } from "@/types/admin";

const PAYMENT_FILTERS: Array<{ value: PaymentStatus | ""; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "REFUND_PENDING", label: "Chờ hoàn tiền" },
  { value: "PAID", label: "Đã thanh toán" },
  { value: "PENDING", label: "Đang chờ" },
  { value: "REFUNDED", label: "Đã hoàn tiền" },
  { value: "FAILED", label: "Thất bại" },
];

export default function AdminPaymentsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<PaymentStatus | "">("");
  const [page, setPage] = useState(1);
  const [refundTarget, setRefundTarget] = useState<AdminPaymentItem | null>(
    null,
  );
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const paymentsQuery = useQuery({
    queryKey: ["admin", "payments", { status, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminPaymentItem>("/admin/payments", {
        query: {
          status: status || undefined,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const refundMutation = useMutation({
    mutationFn: ({ id, refundNote }: { id: string; refundNote?: string }) =>
      api.patch(`/admin/payments/${id}/refund`, {
        ...(refundNote ? { note: refundNote } : {}),
      }),
    onSuccess: () => {
      setRefundTarget(null);
      setNote("");
      setFeedback({
        type: "success",
        text: "Đã xác nhận hoàn tiền thủ công thành công.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "payments"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể xác nhận hoàn tiền",
      });
    },
  });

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
          {row.refundableAmount > 0 &&
          row.refundableAmount < row.amount &&
          (row.status === "REFUND_PENDING" || row.status === "PAID") ? (
            <span className="block text-xs text-muted-foreground">
              Cần hoàn {formatVnd(row.refundableAmount)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => <StatusBadge status={row.status} />,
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
            <CheckCircle2 className="size-3.5" />
            Xác nhận hoàn tiền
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
          Theo dõi giao dịch COD/VNPay và xác nhận các yêu cầu hoàn tiền thủ công.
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

      <DataTable
        columns={columns}
        rows={paymentsQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={paymentsQuery.isLoading}
        errorMessage={
          paymentsQuery.error instanceof ApiError
            ? paymentsQuery.error.message
            : paymentsQuery.isError
              ? "Không tải được danh sách thanh toán"
              : null
        }
        emptyMessage="Chưa có giao dịch thanh toán nào."
        meta={paymentsQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={refundTarget !== null}
        title="Xác nhận đã hoàn tiền"
        description={
          refundTarget
            ? `Xác nhận đã hoàn ${formatVnd(
                refundTarget.refundableAmount > 0
                  ? refundTarget.refundableAmount
                  : refundTarget.amount,
              )} cho đơn ${refundTarget.orderCode}?`
            : undefined
        }
        onClose={() => setRefundTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRefundTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={refundMutation.isPending}
              onClick={() => {
                if (refundTarget) {
                  refundMutation.mutate({
                    id: refundTarget.id,
                    refundNote: note.trim() || undefined,
                  });
                }
              }}
            >
              {refundMutation.isPending ? "Đang lưu..." : "Xác nhận hoàn tiền"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label htmlFor="refund-note" className="text-sm font-medium">
            Ghi chú giao dịch hoàn tiền (tùy chọn)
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
