"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Clock,
  DollarSign,
  Package,
  ShoppingBag,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { RevenueBarChart } from "@/components/dashboard/revenue-bar-chart";
import { StatCard } from "@/components/dashboard/stat-card";
import { useSellerProfile } from "@/components/seller/seller-shell-layout";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatNumber, formatVnd, isoDaysAgo, isoToday } from "@/lib/format";
import type {
  DailyRevenuePoint,
  SellerStatsOverview,
  SellerTopProduct,
} from "@/types/seller";

const RANGE_OPTIONS = [
  { label: "7 ngày", days: 7 },
  { label: "30 ngày", days: 30 },
  { label: "90 ngày", days: 90 },
] as const;

export default function SellerOverviewPage() {
  const { profile } = useSellerProfile();
  const [days, setDays] = useState<number>(30);
  const from = isoDaysAgo(days - 1);
  const to = isoToday();

  const overviewQuery = useQuery({
    queryKey: ["seller", "stats", "overview", from, to],
    queryFn: ({ signal }) =>
      api.get<SellerStatsOverview>("/seller/stats/overview", {
        query: { from, to },
        signal,
      }),
  });

  const revenueQuery = useQuery({
    queryKey: ["seller", "stats", "revenue", from, to],
    queryFn: ({ signal }) =>
      api.get<DailyRevenuePoint[]>("/seller/stats/revenue", {
        query: { from, to },
        signal,
      }),
  });

  const topProductsQuery = useQuery({
    queryKey: ["seller", "stats", "top-products", from, to],
    queryFn: ({ signal }) =>
      api.get<SellerTopProduct[]>("/seller/stats/top-products", {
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
            Tổng quan cửa hàng
          </h1>
          <p className="text-sm text-muted-foreground">
            {profile.store.name} · Theo dõi doanh thu hoàn tất, đơn hàng và tồn
            kho.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
          {RANGE_OPTIONS.map((option) => (
            <Button
              key={option.days}
              type="button"
              size="sm"
              data-testid={`seller-range-${option.days}`}
              variant={days === option.days ? "default" : "ghost"}
              onClick={() => setDays(option.days)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {overviewQuery.isError ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          {overviewQuery.error instanceof ApiError
            ? overviewQuery.error.message
            : "Không tải được số liệu tổng quan cửa hàng."}
        </div>
      ) : null}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          title="Doanh thu đã hoàn tất"
          value={overview ? formatVnd(overview.revenue) : "—"}
          description={`Trong ${days} ngày qua`}
          icon={DollarSign}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Đơn hàng"
          value={overview ? formatNumber(overview.orderCount) : "—"}
          description={`Trong ${days} ngày qua`}
          icon={ShoppingBag}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Chờ xác nhận"
          value={overview ? formatNumber(overview.pendingOrderCount) : "—"}
          description="Kiện hàng mới cần xác nhận"
          icon={Clock}
          highlight={(overview?.pendingOrderCount ?? 0) > 0}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Sản phẩm"
          value={overview ? formatNumber(overview.productCount) : "—"}
          description="Sản phẩm chưa xóa"
          icon={Package}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Sắp hết hàng"
          value={overview ? formatNumber(overview.lowStockCount) : "—"}
          description="Biến thể dưới ngưỡng cảnh báo"
          icon={AlertTriangle}
          highlight={(overview?.lowStockCount ?? 0) > 0}
          isLoading={overviewQuery.isLoading}
        />
        <StatCard
          title="Người theo dõi"
          value={overview ? formatNumber(overview.followerCount) : "—"}
          description="Nhận thông báo khi có sản phẩm mới"
          icon={Users}
          isLoading={overviewQuery.isLoading}
        />
      </div>

      {/* Quick Action Banners */}
      {(overview?.pendingOrderCount ?? 0) > 0 ||
      (overview?.lowStockCount ?? 0) > 0 ? (
        <div className="grid gap-3 md:grid-cols-2">
          {(overview?.pendingOrderCount ?? 0) > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
              <span>
                Bạn có{" "}
                <strong>{overview?.pendingOrderCount} kiện hàng</strong> đang
                chờ xác nhận.
              </span>
              <Button asChild size="sm">
                <Link href="/seller/orders?status=PENDING">Xử lý ngay</Link>
              </Button>
            </div>
          ) : null}
          {(overview?.lowStockCount ?? 0) > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
              <span>
                Có <strong>{overview?.lowStockCount} biến thể</strong> sắp hết
                hàng.
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href="/seller/inventory?lowStock=true">
                  Kiểm tra tồn kho
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Biểu đồ doanh thu & Top sản phẩm */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Doanh thu theo ngày ({days} ngày qua)</CardTitle>
            <CardDescription>
              Từ {from} đến {to} (chỉ tính kiện hàng đã hoàn tất).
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
            <CardTitle>Top sản phẩm bán chạy</CardTitle>
            <CardDescription>
              5 sản phẩm có số lượng bán cao nhất ({days} ngày qua)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {topProductsQuery.isLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }, (_, i) => (
                  <div
                    key={i}
                    className="h-10 animate-pulse rounded bg-muted"
                  />
                ))}
              </div>
            ) : !topProductsQuery.data || topProductsQuery.data.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Chưa có sản phẩm nào phát sinh doanh thu hoàn tất.
              </p>
            ) : (
              <ol className="divide-y">
                {topProductsQuery.data.map((product, idx) => (
                  <li
                    key={product.productId}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <Link
                          href={`/seller/products/${product.productId}`}
                          className="block truncate font-medium hover:underline"
                        >
                          {product.name}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          Đã bán {formatNumber(product.quantitySold)}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold">
                      {formatVnd(product.revenue)}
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
