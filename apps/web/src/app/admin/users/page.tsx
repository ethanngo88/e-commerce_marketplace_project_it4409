"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Search, Unlock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAdminAuth } from "@/components/admin/admin-auth-provider";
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
import { formatDate } from "@/lib/format";
import type { AdminUserItem, Role, UserStatus } from "@/types/admin";

const ROLE_LABELS: Record<Role, string> = {
  CUSTOMER: "Khách hàng",
  SELLER: "Người bán",
  ADMIN: "Quản trị viên",
};

export default function AdminUsersPage() {
  const { user: currentAdmin } = useAdminAuth();
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [pendingTarget, setPendingTarget] = useState<{
    user: AdminUserItem;
    nextStatus: UserStatus;
  } | null>(null);

  const usersQuery = useQuery({
    queryKey: ["admin", "users", { q, role, status, page }],
    queryFn: ({ signal }) =>
      api.getPage<AdminUserItem>("/admin/users", {
        query: {
          q: q || undefined,
          role: role || undefined,
          status: status || undefined,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: UserStatus }) =>
      api.patch<AdminUserItem>(`/admin/users/${id}/status`, {
        status: nextStatus,
      }),
    onSuccess: (updated) => {
      setPendingTarget(null);
      setFeedback({
        type: "success",
        text:
          updated.status === "BANNED"
            ? `Đã khóa tài khoản ${updated.email} và thu hồi mọi phiên đăng nhập.`
            : `Đã mở khóa tài khoản ${updated.email}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật trạng thái tài khoản",
      });
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  const columns: DataTableColumn<AdminUserItem>[] = [
    {
      key: "user",
      header: "Người dùng",
      cell: (row) => (
        <div className="min-w-44">
          <p className="font-medium text-foreground">{row.fullName}</p>
          <p className="text-xs text-muted-foreground">{row.email}</p>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Vai trò",
      cell: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.roles.map((r) => (
            <Badge key={r} variant="secondary" className="text-[11px]">
              {ROLE_LABELS[r]}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: "phone",
      header: "Số điện thoại",
      cell: (row) => (
        <span className="text-muted-foreground">{row.phone ?? "—"}</span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => <StatusBadge status={row.status} kind="user" />,
    },
    {
      key: "createdAt",
      header: "Ngày tạo",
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
      cell: (row) => {
        const isSelf = currentAdmin?.id === row.id;
        return row.status === "ACTIVE" ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isSelf}
            title={isSelf ? "Không thể tự khóa tài khoản của chính mình" : undefined}
            onClick={() =>
              setPendingTarget({ user: row, nextStatus: "BANNED" })
            }
          >
            <Lock className="size-3.5" />
            Khóa
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setPendingTarget({ user: row, nextStatus: "ACTIVE" })
            }
          >
            <Unlock className="size-3.5" />
            Mở khóa
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quản lý người dùng</h1>
        <p className="text-sm text-muted-foreground">
          Tra cứu tài khoản, lọc theo vai trò và khóa/mở khóa tài khoản vi phạm.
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
        <div className="relative min-w-56 flex-1">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo email hoặc họ tên..."
          />
        </div>
        <select
          aria-label="Lọc theo vai trò"
          value={role}
          onChange={(e) => {
            setRole(e.target.value as Role | "");
            setPage(1);
          }}
          className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
        >
          <option value="">Tất cả vai trò</option>
          <option value="CUSTOMER">{ROLE_LABELS.CUSTOMER}</option>
          <option value="SELLER">{ROLE_LABELS.SELLER}</option>
          <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>
        </select>
        <select
          aria-label="Lọc theo trạng thái"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as UserStatus | "");
            setPage(1);
          }}
          className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Hoạt động</option>
          <option value="BANNED">Đã khóa</option>
        </select>
        <Button type="submit" size="sm">
          <Search className="size-3.5" />
          Tìm
        </Button>
      </form>

      <DataTable
        columns={columns}
        rows={usersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={usersQuery.isLoading}
        errorMessage={
          usersQuery.error instanceof ApiError
            ? usersQuery.error.message
            : usersQuery.isError
              ? "Không tải được danh sách người dùng"
              : null
        }
        meta={usersQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={pendingTarget !== null}
        title={
          pendingTarget?.nextStatus === "BANNED"
            ? "Xác nhận khóa tài khoản"
            : "Xác nhận mở khóa tài khoản"
        }
        description={
          pendingTarget
            ? pendingTarget.nextStatus === "BANNED"
              ? `Tài khoản ${pendingTarget.user.email} sẽ bị khóa và toàn bộ phiên đăng nhập hiện tại sẽ bị thu hồi ngay lập tức.`
              : `Mở khóa lại tài khoản ${pendingTarget.user.email}?`
            : undefined
        }
        onClose={() => setPendingTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant={
                pendingTarget?.nextStatus === "BANNED"
                  ? "destructive"
                  : "default"
              }
              disabled={statusMutation.isPending}
              onClick={() => {
                if (pendingTarget) {
                  statusMutation.mutate({
                    id: pendingTarget.user.id,
                    nextStatus: pendingTarget.nextStatus,
                  });
                }
              }}
            >
              {statusMutation.isPending ? "Đang xử lý..." : "Xác nhận"}
            </Button>
          </>
        }
      />
    </div>
  );
}
