"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import {
  Clock,
  DollarSign,
  Package,
  ShoppingBag,
  Store,
  Users,
} from "lucide-react";
import { RevenueBarChart } from "@/components/dashboard/revenue-bar-chart";
import { StatCard } from "@/components/dashboard/stat-card";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/lib/api";
import { formatNumber, formatVnd, isoDaysAgo, isoToday } from "@/lib/format";
import type {
  AdminStatsOverview,
  AdminTopStore,
  DailyRevenuePoint,
} from "@/types/admin";

const RANGE_OPTIONS = [
  { label: "7 ngày", days: 7 },
  { label: "30 ngày", days: 30 },
  { label: "90 ngày", days: 90 },
] as const;

export default function AdminOverviewPage() {
  const [days, setDays] = useState<number>(30);
  const from = isoDaysAgo(days);
  const to = isoToday();

  const overviewQuery = useQuery({
    queryKey: ["admin", "stats", "overview"],
    queryFn: ({ signal }) =>
      api.get<AdminStatsOverview>("/admin/stats/overview", { signal }),
  });

  const revenueQuery = useQuery({
    queryKey: ["admin", "stats", "revenue", from, to],
    queryFn: ({ signal }) =>
      api.get<DailyRevenuePoint[]>("/admin/stats/revenue", {
        query: { from, to },
        signal,
      }),
  });

  const topStoresQuery = useQuery({
    queryKey: ["admin", "stats", "top-stores", from, to],
    queryFn: ({ signal }) =>
      api.get<AdminTopStore[]>("/admin/stats/top-stores", {
        query: { from, to, limit: 5 },
        signal,
      }),
  });

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Tổng quan hệ thống
          </h1>
          <p className="text-sm text-muted-foreground">
            Theo dõi số liệu toàn sàn, hồ sơ chờ duyệt và doanh thu hoàn tất.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
          {RANGE_OPTIONS.map((option) => (
            <Button
              key={option.days}
              type="button"
              size="sm"
              variant={days === option.days ? "default" : "ghost"}
              onClick={() => setDays(option.days)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          title="Tổng doanh thu (COMPLETED)"
          value={overview ? formatVnd(overview.revenue) : "—"}
          description="Tính từ các kiện hàng đã hoàn tất"
          icon={DollarSign}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Tổng người dùng"
          value={overview ? formatNumber(overview.userCount) : "—"}
          description="Tất cả tài khoản trên sàn"
          icon={Users}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Người bán đã duyệt"
          value={overview ? formatNumber(overview.sellerCount) : "—"}
          description="Cửa hàng đang hoạt động"
          icon={Store}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Hồ sơ seller chờ duyệt"
          value={overview ? formatNumber(overview.pendingSellerCount) : "—"}
          description="Cần quản trị viên phê duyệt"
          icon={Clock}
          highlight={(overview?.pendingSellerCount ?? 0) > 0}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Tổng sản phẩm"
          value={overview ? formatNumber(overview.productCount) : "—"}
          description="Chưa bị xóa mềm trên toàn sàn"
          icon={Package}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Tổng đơn hàng"
          value={overview ? formatNumber(overview.orderCount) : "—"}
          description="Đơn đặt từ khách hàng"
          icon={ShoppingBag}
          isLoading={overviewQuery.isLoading}
        />
      </div>

      {/* Quick banner nếu có seller chờ duyệt */}
      {(overview?.pendingSellerCount ?? 0) > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
          <span>
            Hiện có{" "}
            <strong>{overview?.pendingSellerCount} hồ sơ người bán</strong> đang
            chờ phê duyệt.
          </span>
          <Button asChild size="sm">
            <Link href="/admin/sellers">Xem và duyệt ngay</Link>
          </Button>
        </div>
      ) : null}

      {/* Biểu đồ doanh thu & Top stores */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Doanh thu theo ngày ({days} ngày qua)</CardTitle>
            <CardDescription>
              Từ {from} đến {to} (chỉ tính đơn hàng hoàn tất).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueBarChart
              data={revenueQuery.data ?? []}
              isLoading={revenueQuery.isLoading}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top cửa hàng doanh thu cao</CardTitle>
            <CardDescription>5 cửa hàng dẫn đầu trong {days} ngày qua</CardDescription>
          </CardHeader>
          <CardContent>
            {topStoresQuery.isLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="h-10 animate-pulse rounded bg-muted" />
                ))}
              </div>
            ) : !topStoresQuery.data || topStoresQuery.data.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Chưa có cửa hàng nào phát sinh doanh thu hoàn tất.
              </p>
            ) : (
              <ol className="divide-y">
                {topStoresQuery.data.map((store, idx) => (
                  <li
                    key={store.storeId}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{store.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {store.orderCount} đơn hoàn tất
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold">
                      {formatVnd(store.revenue)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
