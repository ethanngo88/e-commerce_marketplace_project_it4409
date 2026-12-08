"use client";

import { useMutation } from "@tanstack/react-query";
import { ExternalLink, ImagePlus, Store } from "lucide-react";
import Link from "next/link";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { useSellerProfile } from "@/components/seller/seller-shell-layout";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { StoreDto, UpdateStoreInput } from "@/types/seller";

const MAX_LOGO_BYTES = 5 * 1024 * 1024;

function StoreInfoForm({
  store,
  isSaving,
  onSave,
}: {
  store: StoreDto;
  isSaving: boolean;
  onSave: (payload: UpdateStoreInput) => void;
}) {
  const [name, setName] = useState(store.name);
  const [description, setDescription] = useState(store.description ?? "");
  const [clientError, setClientError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    if (trimmedName.length < 2 || trimmedName.length > 255) {
      setClientError("Tên cửa hàng phải dài 2–255 ký tự.");
      return;
    }
    if (trimmedDesc.length > 2000) {
      setClientError("Mô tả cửa hàng tối đa 2000 ký tự.");
      return;
    }
    setClientError(null);
    onSave({
      name: trimmedName,
      description: trimmedDesc ? trimmedDesc : null,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {clientError ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {clientError}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="store-name-input" className="text-sm font-medium">
          Tên cửa hàng <span className="text-destructive">*</span>
        </label>
        <Input
          id="store-name-input"
          required
          minLength={2}
          maxLength={255}
          value={name}
          onChange={(e) => setName(e.target.value)}
          data-testid="store-name-input"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="store-desc-input" className="text-sm font-medium">
          Mô tả cửa hàng
        </label>
        <textarea
          id="store-desc-input"
          rows={4}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Giới thiệu cửa hàng, chính sách bảo hành và giao hàng..."
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          data-testid="store-description-input"
        />
      </div>

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={isSaving}
          data-testid="store-save-btn"
        >
          {isSaving ? "Đang lưu..." : "Lưu thông tin cửa hàng"}
        </Button>
      </div>
    </form>
  );
}

export default function SellerStorePage() {
  const { profile, refreshSellerProfile } = useSellerProfile();
  const { seller, store } = profile;

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [logoWarning, setLogoWarning] = useState<string | null>(null);

  const updateStoreMutation = useMutation({
    mutationFn: (payload: UpdateStoreInput) =>
      api.patch<StoreDto>("/seller/store", payload),
    onSuccess: async () => {
      await refreshSellerProfile();
      setFeedback({
        type: "success",
        text: "Đã cập nhật thông tin cửa hàng.",
      });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật thông tin cửa hàng.",
      });
    },
  });

  const uploadLogoMutation = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return api.post<{ logoUrl: string }>("/seller/store/logo", formData);
    },
    onSuccess: async () => {
      setLogoWarning(null);
      await refreshSellerProfile();
      setFeedback({
        type: "success",
        text: "Đã cập nhật logo cửa hàng.",
      });
    },
    onError: (err) => {
      if (
        err instanceof ApiError &&
        (err.status === 503 || err.code === "SERVICE_UNAVAILABLE")
      ) {
        setLogoWarning(
          "Dịch vụ lưu trữ ảnh (Cloudinary) chưa được cấu hình trên môi trường này (503). Bạn vẫn có thể cập nhật tên và mô tả cửa hàng bình thường.",
        );
        return;
      }
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể tải logo lên.",
      });
    },
  });

  function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setFeedback({
        type: "error",
        text: "Logo phải là file JPEG, PNG hoặc WebP.",
      });
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setFeedback({
        type: "error",
        text: "Dung lượng logo tối đa 5MB.",
      });
      return;
    }

    uploadLogoMutation.mutate(file);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Cài đặt cửa hàng
          </h1>
          <p className="text-sm text-muted-foreground">
            Quản lý thông tin hiển thị công khai và logo của cửa hàng.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={`/stores/${store.slug}`}>
            <ExternalLink className="size-3.5" />
            Xem trang cửa hàng
          </Link>
        </Button>
      </div>

      {feedback ? (
        <div
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : "rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Logo & thông tin pháp lý */}
        <Card>
          <CardHeader>
            <CardTitle>Logo & Hồ sơ</CardTitle>
            <CardDescription>
              Đường dẫn: <code>/stores/{store.slug}</code>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-4">
              {store.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={store.logoUrl}
                  alt={store.name}
                  className="size-20 rounded-xl border object-cover"
                />
              ) : (
                <div className="flex size-20 items-center justify-center rounded-xl border bg-muted text-muted-foreground">
                  <Store className="size-8" />
                </div>
              )}

              <div className="space-y-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
                  <ImagePlus className="size-3.5" />
                  <span>
                    {uploadLogoMutation.isPending
                      ? "Đang tải lên..."
                      : "Đổi logo"}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadLogoMutation.isPending}
                    onChange={handleLogoChange}
                    className="sr-only"
                    data-testid="store-logo-input"
                  />
                </label>
                <p className="text-[11px] text-muted-foreground">
                  JPEG/PNG/WebP, tối đa 5MB
                </p>
              </div>
            </div>

            {logoWarning ? (
              <div
                data-testid="cloudinary-logo-unavailable-notice"
                className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
              >
                {logoWarning}
              </div>
            ) : null}

            <dl className="space-y-2 border-t pt-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Trạng thái</dt>
                <dd>
                  <StatusBadge status={seller.status} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Doanh nghiệp</dt>
                <dd className="font-medium text-right">{seller.businessName}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Số điện thoại</dt>
                <dd>{seller.phone}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Mã số thuế</dt>
                <dd>{seller.taxCode || "—"}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Ngày duyệt</dt>
                <dd>{formatDateTime(seller.approvedAt)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {/* Form cập nhật tên & mô tả cửa hàng */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Thông tin cửa hàng</CardTitle>
            <CardDescription>
              Thay đổi tên hoặc mô tả hiển thị trên trang cửa hàng công khai.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StoreInfoForm
              key={`${store.id}-${store.updatedAt}`}
              store={store}
              isSaving={updateStoreMutation.isPending}
              onSave={(payload) => updateStoreMutation.mutate(payload)}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
