"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PaginationMeta } from "@/types/api";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  className?: string;
  cell: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  isLoading?: boolean;
  errorMessage?: string | null;
  emptyMessage?: string;
  meta?: PaginationMeta;
  onPageChange?: (page: number) => void;
}

/**
 * Class chỉ áp dụng dưới 768px: mỗi ô thành một dòng "nhãn – giá trị". Cột đầu là tiêu
 * đề của thẻ, cột `actions` là hàng nút ở cuối thẻ.
 */
function mobileCellClass(index: number, key: string): string {
  if (index === 0) return "max-md:block max-md:pb-2";
  if (key === "actions") return "max-md:flex max-md:justify-end max-md:pt-3";
  return "max-md:flex max-md:items-center max-md:justify-between max-md:gap-4 max-md:text-right max-md:before:shrink-0 max-md:before:text-xs max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]";
}

/**
 * Bảng dữ liệu phân trang dùng chung cho Admin Dashboard (T-28) và Seller Center (T-27).
 *
 * Trên mobile mỗi dòng hiển thị thành một thẻ, để không phải vuốt ngang mới thấy nút thao
 * tác. Vẫn là một bảng duy nhất trong DOM; `role` được ghi rõ vì trình duyệt bỏ ngữ nghĩa
 * bảng khi `display` không còn là `table`.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  isLoading = false,
  errorMessage = null,
  emptyMessage = "Chưa có dữ liệu phù hợp.",
  meta,
  onPageChange,
}: DataTableProps<T>) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <div className="overflow-x-auto">
        <table
          role="table"
          className="w-full border-collapse text-left text-sm max-md:block"
        >
          <thead className="max-md:hidden">
            <tr className="border-b bg-muted/40 text-xs font-medium text-muted-foreground">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn("px-4 py-3 whitespace-nowrap", col.className)}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y max-md:block">
            {isLoading ? (
              Array.from({ length: 5 }, (_, idx) => (
                <tr key={idx} className="max-md:block">
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-3.5 max-md:block max-md:py-2">
                      <div className="h-4 w-full max-w-36 animate-pulse rounded bg-muted" />
                    </td>
                  ))}
                </tr>
              ))
            ) : errorMessage ? (
              <tr className="max-md:block">
                <td
                  colSpan={columns.length}
                  className="px-4 py-10 text-center text-sm text-destructive max-md:block"
                >
                  {errorMessage}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr className="max-md:block">
                <td
                  colSpan={columns.length}
                  className="px-4 py-10 text-center text-sm text-muted-foreground max-md:block"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  role="row"
                  className="transition-colors hover:bg-muted/30 max-md:block max-md:px-4 max-md:py-3"
                >
                  {columns.map((col, index) => (
                    <td
                      key={col.key}
                      role="cell"
                      data-label={col.header}
                      className={cn(
                        "px-4 py-3 align-middle max-md:px-0 max-md:py-1",
                        col.className,
                        mobileCellClass(index, col.key),
                      )}
                    >
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {meta && meta.totalPages > 0 && onPageChange ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            Tổng <strong className="text-foreground">{meta.total}</strong> bản
            ghi · Trang <strong className="text-foreground">{meta.page}</strong>{" "}
            / {meta.totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={meta.page <= 1 || isLoading}
              onClick={() => onPageChange(meta.page - 1)}
            >
              <ChevronLeft className="size-3.5" />
              Trước
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={meta.page >= meta.totalPages || isLoading}
              onClick={() => onPageChange(meta.page + 1)}
            >
              Sau
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
