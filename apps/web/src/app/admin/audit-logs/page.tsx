"use client";

import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AUDIT_ACTION_LABEL,
  AUDIT_TARGET_LABEL,
  SELECT_CLASS,
} from "@/lib/admin-labels";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { AuditLogItem } from "@/types/admin";

interface Filters {
  action: string;
  targetType: string;
  targetId: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = {
  action: "",
  targetType: "",
  targetId: "",
  from: "",
  to: "",
};

export default function AdminAuditLogsPage() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);

  const logsQuery = useQuery({
    queryKey: ["admin", "audit-logs", { ...filters, page }],
    queryFn: ({ signal }) =>
      api.getPage<AuditLogItem>("/admin/audit-logs", {
        query: { ...filters, targetId: filters.targetId.trim(), page, limit: 20 },
        signal,
      }),
  });

  const setFilter = (key: keyof Filters, value: string) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const columns: DataTableColumn<AuditLogItem>[] = [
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
      key: "admin",
      header: "Quản trị viên",
      cell: (row) => (
        <div className="min-w-36">
          <p className="font-medium">{row.admin.fullName}</p>
          <p className="text-xs text-muted-foreground">{row.admin.email}</p>
        </div>
      ),
    },
    {
      key: "action",
      header: "Thao tác",
      cell: (row) => (
        <span className="font-medium" data-testid="audit-log-action">
          {AUDIT_ACTION_LABEL[row.action] ?? row.action}
        </span>
      ),
    },
    {
      key: "target",
      header: "Đối tượng",
      cell: (row) => (
        <div className="min-w-32 text-xs">
          <p>{AUDIT_TARGET_LABEL[row.targetType] ?? row.targetType}</p>
          {row.targetId ? (
            <button
              type="button"
              title="Lọc theo đối tượng này"
              onClick={() => setFilter("targetId", row.targetId ?? "")}
              className="font-mono text-muted-foreground hover:text-foreground hover:underline"
            >
              {row.targetId.length > 13
                ? `${row.targetId.slice(0, 8)}…`
                : row.targetId}
            </button>
          ) : null}
        </div>
      ),
    },
    {
      key: "details",
      header: "Chi tiết",
      cell: (row) =>
        row.details ? (
          <details className="max-w-sm text-xs">
            <summary className="cursor-pointer text-muted-foreground">
              Xem dữ liệu gửi lên
            </summary>
            <pre className="mt-1 max-h-48 overflow-auto rounded-md bg-muted p-2 whitespace-pre-wrap break-all">
              {JSON.stringify(row.details, null, 2)}
            </pre>
          </details>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      key: "ip",
      header: "IP",
      cell: (row) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.ip ?? "—"}
        </span>
      ),
    },
  ];

  const hasFilters = Object.values(filters).some((value) => value !== "");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Nhật ký thao tác</h1>
        <p className="text-sm text-muted-foreground">
          Mọi thao tác thay đổi dữ liệu thành công của quản trị viên: ai làm, làm
          gì, trên đối tượng nào và lúc nào. Mật khẩu và token không bao giờ được
          ghi lại.
        </p>
      </div>

      <div className="grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="space-y-1 text-xs">
          <span className="font-medium">Thao tác</span>
          <select
            value={filters.action}
            onChange={(e) => setFilter("action", e.target.value)}
            className={SELECT_CLASS}
            data-testid="audit-filter-action"
          >
            <option value="">Tất cả</option>
            {Object.entries(AUDIT_ACTION_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium">Loại đối tượng</span>
          <select
            value={filters.targetType}
            onChange={(e) => setFilter("targetType", e.target.value)}
            className={SELECT_CLASS}
          >
            <option value="">Tất cả</option>
            {Object.entries(AUDIT_TARGET_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium">ID đối tượng</span>
          <Input
            value={filters.targetId}
            onChange={(e) => setFilter("targetId", e.target.value)}
            placeholder="UUID..."
            maxLength={64}
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium">Từ ngày</span>
          <Input
            type="date"
            value={filters.from}
            onChange={(e) => setFilter("from", e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium">Đến ngày</span>
          <Input
            type="date"
            value={filters.to}
            onChange={(e) => setFilter("to", e.target.value)}
          />
        </label>
        {hasFilters ? (
          <div className="sm:col-span-2 lg:col-span-5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFilters(EMPTY_FILTERS);
                setPage(1);
              }}
            >
              <RotateCcw className="size-3.5" />
              Xóa bộ lọc
            </Button>
          </div>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        rows={logsQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={logsQuery.isLoading}
        errorMessage={
          logsQuery.error instanceof ApiError
            ? logsQuery.error.message
            : logsQuery.isError
              ? "Không tải được nhật ký thao tác"
              : null
        }
        emptyMessage="Chưa có thao tác nào phù hợp."
        meta={logsQuery.data?.meta}
        onPageChange={setPage}
      />
    </div>
  );
}
