import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface StatCardProps {
  title: string;
  value: string | number;
  description?: string;
  icon: LucideIcon;
  highlight?: boolean;
  isLoading?: boolean;
  className?: string;
}

/**
 * Thẻ KPI dùng chung cho Admin Dashboard (T-28) và Seller Center (T-27).
 */
export function StatCard({
  title,
  value,
  description,
  icon: Icon,
  highlight = false,
  isLoading = false,
  className,
}: StatCardProps) {
  return (
    <Card
      className={cn(
        "gap-2 py-4 transition-colors",
        highlight && "ring-amber-400/70 bg-amber-50/40 dark:bg-amber-950/20",
        className,
      )}
    >
      <CardContent className="flex items-start justify-between gap-3 px-4">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{title}</p>
          {isLoading ? (
            <div className="h-7 w-24 animate-pulse rounded bg-muted" />
          ) : (
            <p className="truncate text-2xl font-bold tracking-tight">{value}</p>
          )}
          {description ? (
            <p className="text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        <div
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground",
            highlight && "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
          )}
        >
          <Icon className="size-4" />
        </div>
      </CardContent>
    </Card>
  );
}
