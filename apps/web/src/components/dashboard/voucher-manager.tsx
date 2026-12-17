"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Power, Search, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { DataTable, type DataTableColumn } from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  describeDiscount,
  describeMinOrder,
  DISCOUNT_TYPE_LABEL,
  normalizeVoucherCode,
  VOUCHER_CODE_PATTERN,
} from "@/lib/voucher";
import type { Voucher, VoucherDiscountType, VoucherState } from "@/types/voucher";

export interface VoucherManagerProps {
  /** "/seller/vouchers" (mã của shop) hoặc "/admin/vouchers" (mã của sàn). */
  endpoint: "/seller/vouchers" | "/admin/vouchers";
  title: string;
  description: string;
}

interface VoucherForm {
  id: string | null;
  code: string;
  name: string;
  discountType: VoucherDiscountType;
  discountValue: string;
  maxDiscount: string;
  minOrderValue: string;
  usageLimit: string;
  perUserLimit: string;
  startsAt: string;
  endsAt: string;
  /** Giá trị lúc mở form sửa: thời gian không đổi thì không gửi lại. */
  initialStartsAt: string;
  initialEndsAt: string;
  isActive: boolean;
}

const STATE_FILTERS: Array<{ value: VoucherState | ""; label: string }> = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "ONGOING", label: "Đang diễn ra" },
  { value: "UPCOMING", label: "Sắp diễn ra" },
  { value: "USED_UP", label: "Hết lượt" },
  { value: "EXPIRED", label: "Hết hạn" },
  { value: "DISABLED", label: "Đã tắt" },
];

/** ISO → giá trị cho <input type="datetime-local"> theo giờ máy người dùng. */
function toLocalInput(iso: string | Date): string {
  const date = new Date(iso);
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function emptyForm(): VoucherForm {
  const now = new Date();
  const startsAt = toLocalInput(now);
  const endsAt = toLocalInput(new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000));
  return {
    id: null,
    code: "",
    name: "",
    discountType: "FIXED_AMOUNT",
    discountValue: "",
    maxDiscount: "",
    minOrderValue: "0",
    usageLimit: "",
    perUserLimit: "1",
    startsAt,
    endsAt,
    initialStartsAt: startsAt,
    initialEndsAt: endsAt,
    isActive: true,
  };
}

function formFromVoucher(v: Voucher): VoucherForm {
  return {
    id: v.id,
    code: v.code,
    name: v.name,
    discountType: v.discountType,
    discountValue: v.discountType === "FREE_SHIPPING" ? "" : String(v.discountValue),
    maxDiscount: v.maxDiscount === null ? "" : String(v.maxDiscount),
    minOrderValue: String(v.minOrderValue),
    usageLimit: v.usageLimit === null ? "" : String(v.usageLimit),
    perUserLimit: String(v.perUserLimit),
    startsAt: toLocalInput(v.startsAt),
    endsAt: toLocalInput(v.endsAt),
    initialStartsAt: toLocalInput(v.startsAt),
    initialEndsAt: toLocalInput(v.endsAt),
    isActive: v.isActive,
  };
}

const toInt = (value: string): number | null =>
  value.trim() === "" ? null : Number(value);

/** Body gửi lên API; trả chuỗi lỗi nếu form chưa hợp lệ. */
function toPayload(form: VoucherForm): Record<string, unknown> | string {
  if (form.id === null && !VOUCHER_CODE_PATTERN.test(normalizeVoucherCode(form.code))) {
    return "Mã gồm 4–20 ký tự chữ không dấu (A–Z) hoặc số";
  }
  if (form.name.trim().length < 2) {
    return "Tên mã phải có ít nhất 2 ký tự";
  }
  const discountValue = toInt(form.discountValue);
  if (form.discountType !== "FREE_SHIPPING" && discountValue === null) {
    return form.discountType === "PERCENTAGE"
      ? "Nhập phần trăm giảm (1–100)"
      : "Nhập số tiền giảm";
  }
  if (!form.startsAt || !form.endsAt) {
    return "Chọn thời gian bắt đầu và kết thúc";
  }
  const body: Record<string, unknown> = {
    name: form.name.trim(),
    discountType: form.discountType,
    minOrderValue: toInt(form.minOrderValue) ?? 0,
    usageLimit: toInt(form.usageLimit),
    perUserLimit: toInt(form.perUserLimit) ?? 1,
    isActive: form.isActive,
  };
  // Khi sửa, chỉ gửi thời gian đã đổi: form làm tròn tới phút, và mã đã hết hạn vẫn
  // sửa được tên hay điều kiện mà không bị bắt gia hạn.
  const isNew = form.id === null;
  if (isNew || form.startsAt !== form.initialStartsAt) {
    body.startsAt = new Date(form.startsAt).toISOString();
  }
  if (isNew || form.endsAt !== form.initialEndsAt) {
    body.endsAt = new Date(form.endsAt).toISOString();
  }
  if (form.discountType !== "FREE_SHIPPING") {
    body.discountValue = discountValue;
  }
  if (form.discountType !== "FIXED_AMOUNT") {
    body.maxDiscount = toInt(form.maxDiscount);
  }
  if (form.id === null) {
    body.code = normalizeVoucherCode(form.code);
  }
  return body;
}

/**
 * Trang quản lý mã giảm giá dùng chung: Seller quản lý mã của cửa hàng mình,
 * Admin quản lý mã của sàn. Mã đã được dùng không xóa được, chỉ tắt được.
 */
export function VoucherManager({ endpoint, title, description }: VoucherManagerProps) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [state, setState] = useState<VoucherState | "">("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<VoucherForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Voucher | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const listKey = ["vouchers", endpoint];
  const vouchersQuery = useQuery({
    queryKey: [...listKey, { q, state, page }],
    queryFn: ({ signal }) =>
      api.getPage<Voucher>(endpoint, {
        query: { q: q || undefined, state: state || undefined, page, limit: 20 },
        signal,
      }),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: listKey });
  const errorText = (err: unknown, fallback: string) =>
    err instanceof ApiError ? err.message : fallback;

  const saveMutation = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: Record<string, unknown> }) =>
      id === null
        ? api.post<Voucher>(endpoint, body)
        : api.patch<Voucher>(`${endpoint}/${id}`, body),
    onSuccess: (saved, { id }) => {
      setForm(null);
      setFeedback({
        type: "success",
        text: id === null ? `Đã tạo mã ${saved.code}.` : `Đã lưu mã ${saved.code}.`,
      });
      void refresh();
    },
    onError: (err) => setFormError(errorText(err, "Không thể lưu mã giảm giá")),
  });

  const toggleMutation = useMutation({
    mutationFn: (v: Voucher) =>
      api.patch<Voucher>(`${endpoint}/${v.id}`, { isActive: !v.isActive }),
    onSuccess: (saved) => {
      setFeedback({
        type: "success",
        text: saved.isActive ? `Đã bật mã ${saved.code}.` : `Đã tắt mã ${saved.code}.`,
      });
      void refresh();
    },
    onError: (err) =>
      setFeedback({ type: "error", text: errorText(err, "Không thể đổi trạng thái mã") }),
  });

  const deleteMutation = useMutation({
    mutationFn: (v: Voucher) => api.delete(`${endpoint}/${v.id}`),
    onSuccess: (_data, v) => {
      setDeleteTarget(null);
      setFeedback({ type: "success", text: `Đã xóa mã ${v.code}.` });
      void refresh();
    },
    onError: (err) => {
      setDeleteTarget(null);
      setFeedback({ type: "error", text: errorText(err, "Không thể xóa mã giảm giá") });
    },
  });

  function openForm(next: VoucherForm) {
    setFormError(null);
    setForm(next);
  }

  function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    const payload = toPayload(form);
    if (typeof payload === "string") {
      setFormError(payload);
      return;
    }
    setFormError(null);
    saveMutation.mutate({ id: form.id, body: payload });
  }

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setQ(searchInput.trim());
    setPage(1);
  }

  const columns: DataTableColumn<Voucher>[] = [
    {
      key: "code",
      header: "Mã",
      cell: (v) => (
        <div className="min-w-40">
          <p className="font-mono font-semibold">{v.code}</p>
          <p className="text-xs text-muted-foreground">{v.name}</p>
        </div>
      ),
    },
    {
      key: "terms",
      header: "Ưu đãi",
      cell: (v) => (
        <div className="min-w-44 text-xs">
          <p className="font-medium">{describeDiscount(v)}</p>
          <p className="text-muted-foreground">{describeMinOrder(v)}</p>
        </div>
      ),
    },
    {
      key: "usage",
      header: "Lượt dùng",
      cell: (v) => (
        <div className="text-xs whitespace-nowrap">
          <p className="font-medium">
            {formatNumber(v.usedCount)} /{" "}
            {v.usageLimit === null ? "∞" : formatNumber(v.usageLimit)}
          </p>
          <p className="text-muted-foreground">{v.perUserLimit} lượt/khách</p>
        </div>
      ),
    },
    {
      key: "period",
      header: "Thời gian",
      cell: (v) => (
        <div className="text-xs whitespace-nowrap text-muted-foreground">
          <p>Từ {formatDateTime(v.startsAt)}</p>
          <p>Đến {formatDateTime(v.endsAt)}</p>
        </div>
      ),
    },
    {
      key: "state",
      header: "Trạng thái",
      cell: (v) => <StatusBadge status={v.state} />,
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      cell: (v) => (
        <div className="flex justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Sửa mã ${v.code}`}
            onClick={() => openForm(formFromVoucher(v))}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={v.isActive ? `Tắt mã ${v.code}` : `Bật mã ${v.code}`}
            disabled={toggleMutation.isPending}
            onClick={() => toggleMutation.mutate(v)}
          >
            <Power className={v.isActive ? "size-3.5 text-emerald-600" : "size-3.5"} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Xóa mã ${v.code}`}
            onClick={() => setDeleteTarget(v)}
          >
            <Trash2 className="size-3.5 text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  const set = <K extends keyof VoucherForm>(key: K, value: VoucherForm[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <Button type="button" onClick={() => openForm(emptyForm())} data-testid="voucher-create-button">
          <Plus className="size-4" />
          Tạo mã giảm giá
        </Button>
      </div>

      {feedback ? (
        <div
          role="status"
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
        <div className="min-w-56 flex-1">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã hoặc tên..."
          />
        </div>
        <select
          aria-label="Lọc trạng thái mã giảm giá"
          value={state}
          onChange={(e) => {
            setState(e.target.value as VoucherState | "");
            setPage(1);
          }}
          className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
        >
          {STATE_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm">
          <Search className="size-3.5" />
          Tìm
        </Button>
      </form>

      <DataTable
        columns={columns}
        rows={vouchersQuery.data?.data ?? []}
        rowKey={(v) => v.id}
        isLoading={vouchersQuery.isLoading}
        errorMessage={
          vouchersQuery.isError
            ? errorText(vouchersQuery.error, "Không tải được danh sách mã giảm giá")
            : null
        }
        emptyMessage="Chưa có mã giảm giá nào."
        meta={vouchersQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={form !== null}
        title={form?.id ? `Sửa mã ${form.code}` : "Tạo mã giảm giá"}
        onClose={() => setForm(null)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setForm(null)}>
              Hủy
            </Button>
            <Button type="submit" form="voucher-form" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Đang lưu..." : "Lưu"}
            </Button>
          </>
        }
      >
        {form ? (
          <form
            id="voucher-form"
            onSubmit={handleSave}
            className="max-h-[60vh] space-y-3 overflow-y-auto pr-1"
          >
            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Mã</span>
                <Input
                  value={form.code}
                  onChange={(e) => set("code", e.target.value.toUpperCase())}
                  disabled={form.id !== null}
                  maxLength={20}
                  placeholder="VD: GIAM50K"
                  className="font-mono uppercase"
                  data-testid="voucher-form-code"
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Loại giảm giá</span>
                <select
                  value={form.discountType}
                  onChange={(e) => set("discountType", e.target.value as VoucherDiscountType)}
                  className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
                  data-testid="voucher-form-type"
                >
                  {(Object.keys(DISCOUNT_TYPE_LABEL) as VoucherDiscountType[]).map((type) => (
                    <option key={type} value={type}>
                      {DISCOUNT_TYPE_LABEL[type]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-sm">
              <span className="font-medium">Tên hiển thị</span>
              <Input
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                maxLength={100}
                placeholder="VD: Giảm 50K cho đơn từ 300K"
                data-testid="voucher-form-name"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              {form.discountType !== "FREE_SHIPPING" ? (
                <label className="space-y-1 text-sm">
                  <span className="font-medium">
                    {form.discountType === "PERCENTAGE" ? "Phần trăm giảm (%)" : "Số tiền giảm (₫)"}
                  </span>
                  <Input
                    type="number"
                    min={1}
                    max={form.discountType === "PERCENTAGE" ? 100 : undefined}
                    value={form.discountValue}
                    onChange={(e) => set("discountValue", e.target.value)}
                    data-testid="voucher-form-value"
                  />
                </label>
              ) : null}
              {form.discountType !== "FIXED_AMOUNT" ? (
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Giảm tối đa (₫, bỏ trống = không giới hạn)</span>
                  <Input
                    type="number"
                    min={1000}
                    value={form.maxDiscount}
                    onChange={(e) => set("maxDiscount", e.target.value)}
                  />
                </label>
              ) : null}
              <label className="space-y-1 text-sm">
                <span className="font-medium">Đơn tối thiểu (₫)</span>
                <Input
                  type="number"
                  min={0}
                  value={form.minOrderValue}
                  onChange={(e) => set("minOrderValue", e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Tổng lượt dùng (bỏ trống = không giới hạn)</span>
                <Input
                  type="number"
                  min={1}
                  value={form.usageLimit}
                  onChange={(e) => set("usageLimit", e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Lượt dùng mỗi khách</span>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={form.perUserLimit}
                  onChange={(e) => set("perUserLimit", e.target.value)}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Bắt đầu</span>
                <Input
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) => set("startsAt", e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Kết thúc</span>
                <Input
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(e) => set("endsAt", e.target.value)}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => set("isActive", e.target.checked)}
                className="size-4 rounded border-input"
              />
              Bật mã (khách dùng được trong thời gian áp dụng)
            </label>
          </form>
        ) : null}
      </ActionDialog>

      <ActionDialog
        open={deleteTarget !== null}
        title="Xóa mã giảm giá"
        description={
          deleteTarget
            ? `Xóa mã ${deleteTarget.code}? Mã đã được dùng trong đơn hàng thì không xóa được; khi đó hãy tắt mã.`
            : undefined
        }
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
            >
              {deleteMutation.isPending ? "Đang xóa..." : "Xóa"}
            </Button>
          </>
        }
      />
    </div>
  );
}
