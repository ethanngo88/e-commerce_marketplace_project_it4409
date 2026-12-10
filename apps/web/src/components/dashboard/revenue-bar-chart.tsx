"use client";

import { useState } from "react";
import { formatVnd } from "@/lib/format";
import type { DailyRevenuePoint } from "@/types/admin";

export interface RevenueBarChartProps {
  data: DailyRevenuePoint[];
  isLoading?: boolean;
  emptyMessage?: string;
}

/**
 * Biểu đồ cột doanh thu theo ngày thuần SVG (không cần thư viện ngoài),
 * dùng chung cho thống kê Admin (T-28) và Seller Center (T-27).
 */
export function RevenueBarChart({
  data,
  isLoading = false,
  emptyMessage = "Chưa có đơn hoàn tất trong khoảng thời gian đã chọn.",
}: RevenueBarChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (isLoading) {
    return (
      <div className="flex h-56 items-end gap-2 rounded-lg bg-muted/30 p-4">
        {Array.from({ length: 12 }, (_, idx) => (
          <div
            key={idx}
            className="flex-1 animate-pulse rounded-t bg-muted"
            style={{ height: `${25 + ((idx * 17) % 65)}%` }}
          />
        ))}
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  const maxRevenue = Math.max(...data.map((d) => d.revenue), 1);
  const activePoint =
    hoveredIndex !== null && data[hoveredIndex] ? data[hoveredIndex] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Đỉnh cao nhất: {formatVnd(maxRevenue)}</span>
        <span className="font-medium text-foreground">
          {activePoint
            ? `${activePoint.date}: ${formatVnd(activePoint.revenue)} (${activePoint.orderCount} đơn)`
            : "Di chuột vào cột để xem chi tiết từng ngày"}
        </span>
      </div>

      <div className="flex h-56 items-end gap-1.5 overflow-x-auto rounded-lg border bg-muted/15 px-3 pt-6 pb-3">
        {data.map((point, index) => {
          const heightPct = Math.max((point.revenue / maxRevenue) * 100, 4);
          const isActive = hoveredIndex === index;
          return (
            <div
              key={point.date}
              className="group flex h-full min-w-6 flex-1 flex-col items-center justify-end gap-1.5"
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <div className="relative flex w-full flex-1 items-end justify-center">
                <div
                  className={
                    isActive
                      ? "w-full max-w-9 rounded-t-md bg-primary transition-all"
                      : "w-full max-w-9 rounded-t-md bg-primary/70 transition-all hover:bg-primary"
                  }
                  style={{ height: `${heightPct}%` }}
                  title={`${point.date}: ${formatVnd(point.revenue)} (${point.orderCount} đơn)`}
                />
              </div>
              <span className="text-[10px] text-muted-foreground">
                {point.date.slice(5)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
