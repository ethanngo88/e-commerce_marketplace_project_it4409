"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ImageOff,
  ImageUp,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { BANNER_THEMES, PromoBanner } from "@/components/shop/promo-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BANNER_THEME_LABEL, SELECT_CLASS } from "@/lib/admin-labels";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { getSafeRedirect } from "@/lib/safe-redirect";
import { cn } from "@/lib/utils";
import type { AdminBanner, BannerTheme } from "@/types/admin";

const MAX_BANNERS = 20;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

interface FormState {
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  linkUrl: string;
  theme: BannerTheme;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
}

const EMPTY_FORM: FormState = {
  eyebrow: "",
  title: "",
  description: "",
  ctaLabel: "Xem ngay",
  linkUrl: "/products",
  theme: "PROMO",
  isActive: true,
  startsAt: "",
  endsAt: "",
};

/** ISO → giá trị của `<input type="datetime-local">` theo giờ máy người dùng. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

function formFrom(banner: AdminBanner): FormState {
  return {
    eyebrow: banner.eyebrow ?? "",
    title: banner.title,
    description: banner.description ?? "",
    ctaLabel: banner.ctaLabel,
    linkUrl: banner.linkUrl,
    theme: banner.theme,
    isActive: banner.isActive,
    startsAt: toLocalInput(banner.startsAt),
    endsAt: toLocalInput(banner.endsAt),
  };
}

type Visibility = "showing" | "off" | "scheduled" | "ended";

function visibilityOf(banner: AdminBanner, now: number): Visibility {
  if (!banner.isActive) return "off";
  if (banner.startsAt && new Date(banner.startsAt).getTime() > now) {
    return "scheduled";
  }
  if (banner.endsAt && new Date(banner.endsAt).getTime() <= now) {
    return "ended";
  }
  return "showing";
}

const VISIBILITY_BADGE: Record<Visibility, { status: string; label: string }> = {
  showing: { status: "ACTIVE", label: "Đang hiển thị" },
  off: { status: "HIDDEN", label: "Đang tắt" },
  scheduled: { status: "PENDING", label: "Chờ tới giờ" },
  ended: { status: "EXPIRED", label: "Đã hết hạn" },
};

export default function AdminBannersPage() {
  const queryClient = useQueryClient();
  const [now] = useState(() => Date.now());
  const [editing, setEditing] = useState<AdminBanner | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AdminBanner | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<string | null>(null);

  const bannersQuery = useQuery({
    queryKey: ["admin", "banners"],
    queryFn: ({ signal }) => api.get<AdminBanner[]>("/admin/banners", { signal }),
  });
  const banners = bannersQuery.data ?? [];
  const showing = banners.filter((b) => visibilityOf(b, now) === "showing");

  const onError = (fallback: string) => (err: unknown) =>
    setFeedback({
      type: "error",
      text: err instanceof ApiError ? err.message : fallback,
    });
  const refresh = (text: string) => {
    setFeedback({ type: "success", text });
    void queryClient.invalidateQueries({ queryKey: ["admin", "banners"] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: Record<string, unknown> }) =>
      id
        ? api.patch<AdminBanner>(`/admin/banners/${id}`, body)
        : api.post<AdminBanner>("/admin/banners", body),
    onSuccess: (saved, { id }) => {
      setEditing(null);
      refresh(id ? `Đã lưu banner "${saved.title}".` : `Đã tạo banner "${saved.title}".`);
    },
    onError: (err) =>
      setFormError(err instanceof ApiError ? err.message : "Không lưu được banner"),
  });

  const toggleMutation = useMutation({
    mutationFn: (banner: AdminBanner) =>
      api.patch<AdminBanner>(`/admin/banners/${banner.id}`, {
        isActive: !banner.isActive,
      }),
    onSuccess: (saved) =>
      refresh(saved.isActive ? `Đã bật "${saved.title}".` : `Đã tắt "${saved.title}".`),
    onError: onError("Không đổi được trạng thái banner"),
  });

  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) =>
      api.put<AdminBanner[]>("/admin/banners/order", { ids }),
    onSuccess: (list) => {
      queryClient.setQueryData(["admin", "banners"], list);
      setFeedback({ type: "success", text: "Đã lưu thứ tự banner." });
    },
    onError: onError("Không lưu được thứ tự banner"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/banners/${id}`),
    onSuccess: () => {
      const title = deleting?.title ?? "";
      setDeleting(null);
      refresh(`Đã xóa banner "${title}".`);
    },
    onError: (err) => {
      setDeleting(null);
      onError("Không xóa được banner")(err);
    },
  });

  const imageMutation = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File | null }) => {
      if (!file) return api.delete<AdminBanner>(`/admin/banners/${id}/image`);
      const data = new FormData();
      data.append("file", file);
      return api.post<AdminBanner>(`/admin/banners/${id}/image`, data);
    },
    onSuccess: (saved, { file }) =>
      refresh(file ? `Đã đổi ảnh của "${saved.title}".` : `Đã gỡ ảnh của "${saved.title}".`),
    onError: onError("Không cập nhật được ảnh banner"),
  });

  const busy =
    toggleMutation.isPending ||
    reorderMutation.isPending ||
    imageMutation.isPending ||
    deleteMutation.isPending;

  function openEditor(target: AdminBanner | "new") {
    setForm(target === "new" ? EMPTY_FORM : formFrom(target));
    setFormError(null);
    setEditing(target);
  }

  function move(index: number, delta: number) {
    const ids = banners.map((b) => b.id);
    const next = index + delta;
    if (next < 0 || next >= ids.length) return;
    [ids[index], ids[next]] = [ids[next], ids[index]];
    reorderMutation.mutate(ids);
  }

  function pickImage(id: string) {
    uploadTargetRef.current = id;
    fileInputRef.current?.click();
  }

  function handleFile(file: File | undefined) {
    const id = uploadTargetRef.current;
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file || !id) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setFeedback({ type: "error", text: "Chỉ nhận ảnh JPEG, PNG hoặc WebP." });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFeedback({ type: "error", text: "Ảnh không được lớn hơn 5MB." });
      return;
    }
    imageMutation.mutate({ id, file });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.title.trim() || !form.ctaLabel.trim()) {
      setFormError("Vui lòng nhập tiêu đề và nhãn nút");
      return;
    }
    const link = form.linkUrl.trim();
    if (getSafeRedirect(link, "") !== link) {
      setFormError('Đường dẫn phải bắt đầu bằng "/", ví dụ /products?categorySlug=sach');
      return;
    }
    if (form.startsAt && form.endsAt && form.endsAt <= form.startsAt) {
      setFormError("Thời điểm kết thúc phải sau thời điểm bắt đầu");
      return;
    }
    setFormError(null);
    saveMutation.mutate({
      id: editing === "new" || editing === null ? null : editing.id,
      body: {
        eyebrow: form.eyebrow.trim() || null,
        title: form.title.trim(),
        description: form.description.trim() || null,
        ctaLabel: form.ctaLabel.trim(),
        linkUrl: link,
        theme: form.theme,
        isActive: form.isActive,
        startsAt: fromLocalInput(form.startsAt),
        endsAt: fromLocalInput(form.endsAt),
      },
    });
  }

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Banner trang chủ</h1>
          <p className="text-sm text-muted-foreground">
            Carousel trên trang chủ hiển thị tối đa 10 banner đang bật và đang
            trong khung giờ, theo thứ tự dưới đây.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => openEditor("new")}
          disabled={banners.length >= MAX_BANNERS}
          data-testid="banner-create"
        >
          <Plus className="size-3.5" />
          Thêm banner
        </Button>
      </div>

      {feedback ? (
        <div
          role="status"
          data-testid="banner-feedback"
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : "rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Xem trước ({showing.length} banner đang hiển thị)
        </h2>
        {showing.length > 0 ? (
          <PromoBanner banners={showing.slice(0, 10)} />
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            Không có banner nào đang hiển thị: trang chủ sẽ ẩn khu vực banner.
          </p>
        )}
      </section>

      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
        data-testid="banner-image-input"
      />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Tất cả banner ({banners.length}/{MAX_BANNERS})
        </h2>
        {bannersQuery.isLoading ? (
          <div className="h-40 animate-pulse rounded-xl bg-muted" />
        ) : bannersQuery.isError ? (
          <p className="text-sm text-destructive">
            {bannersQuery.error instanceof ApiError
              ? bannersQuery.error.message
              : "Không tải được danh sách banner"}
          </p>
        ) : banners.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có banner nào.</p>
        ) : (
          <ol className="divide-y overflow-hidden rounded-xl border bg-card">
            {banners.map((banner, index) => {
              const badge = VISIBILITY_BADGE[visibilityOf(banner, now)];
              return (
                <li
                  key={banner.id}
                  className="flex flex-col gap-3 p-3 md:flex-row md:items-center"
                  data-testid={`banner-row-${index}`}
                >
                  <div
                    className={cn(
                      "relative h-16 w-full shrink-0 overflow-hidden rounded-lg bg-gradient-to-br md:w-28",
                      BANNER_THEMES[banner.theme].background,
                    )}
                  >
                    {banner.imageUrl ? (
                      <Image
                        src={banner.imageUrl}
                        alt=""
                        fill
                        sizes="112px"
                        className="object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{banner.title}</p>
                      <StatusBadge status={badge.status} label={badge.label} />
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {banner.ctaLabel} → {banner.linkUrl}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {BANNER_THEME_LABEL[banner.theme]}
                      {banner.startsAt || banner.endsAt
                        ? ` · ${banner.startsAt ? formatDateTime(banner.startsAt) : "…"} – ${banner.endsAt ? formatDateTime(banner.endsAt) : "…"}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Đưa lên"
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Đưa xuống"
                      disabled={busy || index === banners.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => toggleMutation.mutate(banner)}
                      data-testid={`banner-toggle-${index}`}
                    >
                      {banner.isActive ? "Tắt" : "Bật"}
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Tải ảnh nền"
                      title="Tải ảnh nền (JPEG/PNG/WebP, ≤ 5MB)"
                      disabled={busy}
                      onClick={() => pickImage(banner.id)}
                    >
                      <ImageUp className="size-3.5" />
                    </Button>
                    {banner.imageUrl ? (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Gỡ ảnh nền"
                        title="Gỡ ảnh nền"
                        disabled={busy}
                        onClick={() =>
                          imageMutation.mutate({ id: banner.id, file: null })
                        }
                      >
                        <ImageOff className="size-3.5" />
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Sửa banner"
                      disabled={busy}
                      onClick={() => openEditor(banner)}
                      data-testid={`banner-edit-${index}`}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="destructive"
                      aria-label="Xóa banner"
                      disabled={busy}
                      onClick={() => setDeleting(banner)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <ActionDialog
        open={editing !== null}
        title={editing === "new" ? "Thêm banner" : "Sửa banner"}
        onClose={() => {
          if (!saveMutation.isPending) setEditing(null);
        }}
      >
        <form
          onSubmit={handleSubmit}
          noValidate
          className="max-h-[65vh] space-y-3 overflow-y-auto pr-1"
        >
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Dòng nhỏ phía trên (tùy chọn)</span>
            <Input
              value={form.eyebrow}
              maxLength={60}
              onChange={(e) => set("eyebrow", e.target.value)}
              placeholder="VD: Tuần lễ công nghệ"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Tiêu đề</span>
            <Input
              value={form.title}
              maxLength={120}
              onChange={(e) => set("title", e.target.value)}
              data-testid="banner-form-title"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Mô tả (tùy chọn)</span>
            <Input
              value={form.description}
              maxLength={300}
              onChange={(e) => set("description", e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Nhãn nút</span>
              <Input
                value={form.ctaLabel}
                maxLength={40}
                onChange={(e) => set("ctaLabel", e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Kiểu nền</span>
              <select
                value={form.theme}
                onChange={(e) => set("theme", e.target.value as BannerTheme)}
                className={SELECT_CLASS}
              >
                {(Object.keys(BANNER_THEME_LABEL) as BannerTheme[]).map((t) => (
                  <option key={t} value={t}>
                    {BANNER_THEME_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Đường dẫn của nút</span>
            <Input
              value={form.linkUrl}
              maxLength={300}
              onChange={(e) => set("linkUrl", e.target.value)}
              placeholder="/products?categorySlug=sach"
              className="font-mono"
              data-testid="banner-form-link"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Bắt đầu (tùy chọn)</span>
              <Input
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => set("startsAt", e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Kết thúc (tùy chọn)</span>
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
              className="size-4"
            />
            Bật banner
          </label>
          {formError ? (
            <p className="text-sm text-destructive" role="alert">
              {formError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={saveMutation.isPending}
              onClick={() => setEditing(null)}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={saveMutation.isPending}
              data-testid="banner-form-submit"
            >
              {saveMutation.isPending ? "Đang lưu..." : "Lưu banner"}
            </Button>
          </div>
        </form>
      </ActionDialog>

      <ActionDialog
        open={deleting !== null}
        title="Xóa banner?"
        description={`"${deleting?.title ?? ""}" sẽ bị xóa cùng ảnh nền. Muốn ẩn tạm thời thì dùng nút Tắt.`}
        onClose={() => {
          if (!deleteMutation.isPending) setDeleting(null);
        }}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleting(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleting && deleteMutation.mutate(deleting.id)}
            >
              {deleteMutation.isPending ? "Đang xóa..." : "Xóa banner"}
            </Button>
          </>
        }
      />
    </div>
  );
}
