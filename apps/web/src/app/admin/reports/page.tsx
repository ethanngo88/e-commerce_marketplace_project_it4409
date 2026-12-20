"use client";

import { Download, FileSpreadsheet } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SELECT_CLASS } from "@/lib/admin-labels";
import { api, ApiError } from "@/lib/api";

const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

const SELLER_ORDER_STATUSES: Array<{ value: string; label: string }> = [
  { value: "", label: "Mọi trạng thái" },
  { value: "PENDING", label: "Chờ xác nhận" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "SHIPPING", label: "Đang giao" },
  { value: "DELIVERED", label: "Đã giao" },
  { value: "COMPLETED", label: "Hoàn tất" },
  { value: "CANCELLED", label: "Đã hủy" },
];

/** Ngày (UTC) dạng YYYY-MM-DD, cách hôm nay `daysAgo` ngày. */
function isoDay(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);
}

function rangeError(from: string, to: string): string | null {
  if (!from || !to) return "Vui lòng chọn đủ từ ngày và đến ngày";
  if (from > to) return "Từ ngày không được sau đến ngày";
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS;
  if (days > MAX_RANGE_DAYS) {
    return `Mỗi lần xuất tối đa ${MAX_RANGE_DAYS} ngày`;
  }
  return null;
}

/** Lưu Blob thành file trên máy người dùng. */
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function ReportCard({
  id,
  title,
  description,
  endpoint,
  fallbackName,
  withStatus,
}: {
  id: string;
  title: string;
  description: string;
  endpoint: string;
  fallbackName: string;
  withStatus?: boolean;
}) {
  const [from, setFrom] = useState(() => isoDay(30));
  const [to, setTo] = useState(() => isoDay(0));
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = rangeError(from, to);
    if (error) {
      setMessage({ type: "error", text: error });
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      const { blob, filename } = await api.download(endpoint, {
        query: { from, to, status: withStatus ? status : undefined },
      });
      const name = filename ?? `${fallbackName}_${from}_${to}.csv`;
      saveBlob(blob, name);
      setMessage({ type: "success", text: `Đã tải ${name}` });
    } catch (err) {
      setMessage({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không xuất được báo cáo",
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-3 rounded-xl border bg-card p-4"
      data-testid={`report-${id}`}
    >
      <div className="flex items-start gap-3">
        <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="font-medium">Từ ngày</span>
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            data-testid={`report-${id}-from`}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium">Đến ngày</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            data-testid={`report-${id}-to`}
          />
        </label>
        {withStatus ? (
          <label className="space-y-1 text-sm">
            <span className="font-medium">Trạng thái</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className={SELECT_CLASS}
            >
              {SELLER_ORDER_STATUSES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {message ? (
        <p
          role="status"
          className={
            message.type === "error"
              ? "text-sm text-destructive"
              : "text-sm text-emerald-700 dark:text-emerald-300"
          }
        >
          {message.text}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={pending}
          data-testid={`report-${id}-download`}
        >
          <Download className="size-3.5" />
          {pending ? "Đang xuất..." : "Tải file CSV"}
        </Button>
      </div>
    </form>
  );
}

export default function AdminReportsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Xuất báo cáo</h1>
        <p className="text-sm text-muted-foreground">
          File CSV mở được bằng Excel hoặc Google Sheets. Ngày tính theo giờ UTC,
          giống biểu đồ ở trang Tổng quan; mỗi lần xuất tối đa {MAX_RANGE_DAYS}{" "}
          ngày.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ReportCard
          id="orders"
          title="Đơn hàng"
          description="Mỗi dòng là một kiện hàng của một cửa hàng, đặt trong khoảng ngày đã chọn."
          endpoint="/admin/reports/orders.csv"
          fallbackName="don-hang"
          withStatus
        />
        <ReportCard
          id="revenue"
          title="Doanh thu theo ngày"
          description="Doanh thu từ kiện hàng đã hoàn tất, mỗi ngày một dòng, dòng cuối là tổng."
          endpoint="/admin/reports/revenue.csv"
          fallbackName="doanh-thu"
        />
      </div>
    </div>
  );
}
