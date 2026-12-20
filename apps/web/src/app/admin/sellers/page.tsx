"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle2, RotateCcw, Search, XCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { FeedbackBanner, type Feedback } from "@/components/feedback-banner";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { AdminSellerItem, SellerStatus } from "@/types/admin";

type AdminTargetSellerStatus = "APPROVED" | "REJECTED" | "SUSPENDED";

const STATUS_TABS: Array<{ value: SellerStatus | ""; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "PENDING", label: "Chờ duyệt" },
  { value: "APPROVED", label: "Đã duyệt" },
  { value: "REJECTED", label: "Từ chối" },
  { value: "SUSPENDED", label: "Tạm ngưng" },
];

/** Mở từ thông báo thì có sẵn từ khóa `q`: tìm trong mọi trạng thái, kể cả đã duyệt. */
function AdminSellersContent({ initialQ }: { initialQ: string }) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState(initialQ);
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState<SellerStatus | "">(
    initialQ ? "" : "PENDING",
  );
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [dialogState, setDialogState] = useState<{
    seller: AdminSellerItem;
    target: AdminTargetSellerStatus;
  } | null>(null);
  const [reason, setReason] = useState("");

  const sellersQuery = useQuery({
    queryKey: ["admin", "sellers", { q, status, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminSellerItem>("/admin/sellers", {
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
      nextStatus: AdminTargetSellerStatus;
      nextReason?: string;
    }) =>
      api.patch(`/admin/sellers/${id}/status`, {
        status: nextStatus,
        ...(nextReason ? { reason: nextReason } : {}),
      }),
    onSuccess: () => {
      setDialogState(null);
      setReason("");
      setFeedback({
        type: "success",
        text: "Đã cập nhật trạng thái hồ sơ người bán thành công.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "sellers"] });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "stats", "overview"],
      });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          errorMessage(err, "Không thể cập nhật trạng thái người bán"),
      });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  function openDialog(seller: AdminSellerItem, target: AdminTargetSellerStatus) {
    setReason("");
    setDialogState({ seller, target });
  }

  const requiresReason =
    dialogState?.target === "REJECTED" || dialogState?.target === "SUSPENDED";

  const columns: DataTableColumn<AdminSellerItem>[] = [
    {
      key: "store",
      header: "Cửa hàng / Doanh nghiệp",
      cell: (row) => (
        <div className="min-w-44">
          <p className="font-medium text-foreground">
            {row.store?.name ?? row.businessName}
          </p>
          <p className="text-xs text-muted-foreground">
            {row.businessName} · {row.phone}
          </p>
        </div>
      ),
    },
    {
      key: "owner",
      header: "Tài khoản",
      cell: (row) => (
        <div>
          <p className="text-sm">{row.user.fullName}</p>
          <p className="text-xs text-muted-foreground">{row.user.email}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => (
        <div className="space-y-1">
          <StatusBadge status={row.status} />
          {row.rejectionReason ? (
            <p className="max-w-52 truncate text-xs text-muted-foreground" title={row.rejectionReason}>
              Lý do: {row.rejectionReason}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Ngày đăng ký",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {formatDate(row.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      className: "text-right",
      cell: (row) => (
        <div className="flex justify-end gap-1.5">
          {row.status === "PENDING" ? (
            <>
              <Button
                type="button"
                size="sm"
                onClick={() => openDialog(row, "APPROVED")}
              >
                <CheckCircle2 className="size-3.5" />
                Duyệt
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => openDialog(row, "REJECTED")}
              >
                <XCircle className="size-3.5" />
                Từ chối
              </Button>
            </>
          ) : null}
          {row.status === "APPROVED" ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => openDialog(row, "SUSPENDED")}
            >
              <Ban className="size-3.5" />
              Tạm ngưng
            </Button>
          ) : null}
          {row.status === "SUSPENDED" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openDialog(row, "APPROVED")}
            >
              <RotateCcw className="size-3.5" />
              Mở lại
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quản lý người bán</h1>
        <p className="text-sm text-muted-foreground">
          Duyệt hồ sơ đăng ký mở cửa hàng, từ chối hoặc tạm ngưng người bán vi phạm.
        </p>
      </div>

      <FeedbackBanner feedback={feedback} />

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
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm cửa hàng, email..."
            className="w-56"
          />
          <Button type="submit" size="sm">
            <Search className="size-3.5" />
            Tìm
          </Button>
        </form>
      </div>

      <DataTable
        columns={columns}
        rows={sellersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={sellersQuery.isLoading}
        errorMessage={
          sellersQuery.isError ? errorMessage(sellersQuery.error, "Không tải được danh sách người bán") : null
        }
        emptyMessage="Không có hồ sơ người bán nào trong mục này."
        meta={sellersQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={dialogState !== null}
        title={
          dialogState?.target === "APPROVED"
            ? "Phê duyệt / Mở lại người bán"
            : dialogState?.target === "REJECTED"
              ? "Từ chối hồ sơ người bán"
              : "Tạm ngưng hoạt động người bán"
        }
        description={
          dialogState
            ? `Cửa hàng: ${dialogState.seller.store?.name ?? dialogState.seller.businessName} (${dialogState.seller.user.email})`
            : undefined
        }
        onClose={() => setDialogState(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogState(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant={
                dialogState?.target === "APPROVED" ? "default" : "destructive"
              }
              disabled={
                statusMutation.isPending ||
                (requiresReason && reason.trim().length < 2)
              }
              onClick={() => {
                if (dialogState) {
                  statusMutation.mutate({
                    id: dialogState.seller.id,
                    nextStatus: dialogState.target,
                    nextReason: requiresReason ? reason.trim() : undefined,
                  });
                }
              }}
            >
              {statusMutation.isPending ? "Đang lưu..." : "Xác nhận"}
            </Button>
          </>
        }
      >
        {requiresReason ? (
          <div className="space-y-1.5">
            <label htmlFor="seller-reason" className="text-sm font-medium">
              Lý do <span className="text-destructive">*</span>
            </label>
            <textarea
              id="seller-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Nhập lý do gửi tới người bán..."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Sau khi duyệt, tài khoản sẽ được gán vai trò SELLER và nhận thông
            báo tự động để bắt đầu đăng bán sản phẩm.
          </p>
        )}
      </ActionDialog>
    </div>
  );
}

/** `key`: bấm thông báo khác khi đang ở sẵn trang này thì bộ lọc phải đổi theo. */
function AdminSellersFromUrl() {
  const q = useSearchParams().get("q") ?? "";
  return <AdminSellersContent key={q} initialQ={q} />;
}

export default function AdminSellersPage() {
  return (
    <Suspense fallback={null}>
      <AdminSellersFromUrl />
    </Suspense>
  );
}
