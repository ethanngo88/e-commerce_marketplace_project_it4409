"use client";

import { useQuery } from "@tanstack/react-query";
import { User } from "lucide-react";
import { useState } from "react";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { SafeImage } from "@/components/shop/safe-image";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { StoreFollower } from "@/types/social";

const columns: DataTableColumn<StoreFollower>[] = [
  {
    key: "user",
    header: "Người theo dõi",
    cell: (row) => (
      <div className="flex items-center gap-3">
        <div className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
          {row.avatarUrl ? (
            <SafeImage src={row.avatarUrl} alt={row.fullName} />
          ) : (
            <User className="size-4 text-muted-foreground" />
          )}
        </div>
        <span className="font-medium">{row.fullName}</span>
      </div>
    ),
  },
  {
    key: "followedAt",
    header: "Theo dõi từ",
    className: "whitespace-nowrap",
    cell: (row) => formatDateTime(row.followedAt),
  },
];

export default function SellerFollowersPage() {
  const [page, setPage] = useState(1);
  const followersQuery = useQuery({
    queryKey: ["seller", "followers", page],
    queryFn: ({ signal }) =>
      api.getPage<StoreFollower>("/seller/followers", {
        query: { page, limit: 20 },
        signal,
      }),
  });

  const total = followersQuery.data?.meta.total;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Người theo dõi</h1>
        <p className="text-sm text-muted-foreground">
          {typeof total === "number"
            ? `${formatNumber(total)} người đang theo dõi cửa hàng. Họ nhận thông báo khi bạn đăng bán sản phẩm mới.`
            : "Khách theo dõi nhận thông báo khi bạn đăng bán sản phẩm mới."}
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={followersQuery.data?.data ?? []}
        rowKey={(row) => row.userId}
        isLoading={followersQuery.isLoading}
        errorMessage={
          followersQuery.error instanceof ApiError
            ? followersQuery.error.message
            : followersQuery.isError
              ? "Không tải được danh sách người theo dõi."
              : null
        }
        emptyMessage="Chưa có ai theo dõi cửa hàng."
        meta={followersQuery.data?.meta}
        onPageChange={setPage}
      />
    </div>
  );
}
