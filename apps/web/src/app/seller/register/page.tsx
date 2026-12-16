"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  Store,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError, refreshAccessToken } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type {
  RegisterSellerInput,
  SellerWithStore,
  UpdateSellerProfileInput,
} from "@/types/seller";

const VN_PHONE_REGEX = /^0\d{9}$/;

interface SellerFormFields {
  businessName: string;
  phone: string;
  taxCode: string;
  storeName: string;
  storeDescription: string;
}

function validateForm(values: SellerFormFields): string | null {
  const businessName = values.businessName.trim();
  const phone = values.phone.trim();
  const storeName = values.storeName.trim();
  const taxCode = values.taxCode.trim();
  const storeDescription = values.storeDescription.trim();

  if (businessName.length < 2 || businessName.length > 255) {
    return "Tên doanh nghiệp / hộ kinh doanh phải dài 2–255 ký tự.";
  }
  if (!VN_PHONE_REGEX.test(phone)) {
    return "Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0.";
  }
  if (taxCode.length > 50) {
    return "Mã số thuế tối đa 50 ký tự.";
  }
  if (storeName.length < 2 || storeName.length > 255) {
    return "Tên cửa hàng phải dài 2–255 ký tự.";
  }
  if (storeDescription.length > 2000) {
    return "Mô tả cửa hàng tối đa 2000 ký tự.";
  }
  return null;
}

function SellerProfileForm({
  mode,
  initialValues,
  isPending,
  errorText,
  submitLabel,
  onSubmit,
}: {
  mode: "register" | "resubmit";
  initialValues: SellerFormFields;
  isPending: boolean;
  errorText: string | null;
  submitLabel: string;
  onSubmit: (values: SellerFormFields) => void;
}) {
  const [values, setValues] = useState<SellerFormFields>(initialValues);
  const [clientError, setClientError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validationError = validateForm(values);
    if (validationError) {
      setClientError(validationError);
      return;
    }
    setClientError(null);
    onSubmit(values);
  }

  const displayError = clientError ?? errorText;

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4"
      data-testid={
        mode === "register" ? "seller-register-form" : "seller-resubmit-form"
      }
    >
      {displayError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        >
          {displayError}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="seller-business-name" className="text-sm font-medium">
            Tên doanh nghiệp / Hộ kinh doanh{" "}
            <span className="text-destructive">*</span>
          </label>
          <Input
            id="seller-business-name"
            name="businessName"
            required
            minLength={2}
            maxLength={255}
            value={values.businessName}
            onChange={(e) =>
              setValues((prev) => ({ ...prev, businessName: e.target.value }))
            }
            placeholder="Ví dụ: Công ty TNHH Thời trang Minh An"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="seller-phone" className="text-sm font-medium">
            Số điện thoại liên hệ <span className="text-destructive">*</span>
          </label>
          <Input
            id="seller-phone"
            name="phone"
            required
            value={values.phone}
            onChange={(e) =>
              setValues((prev) => ({ ...prev, phone: e.target.value }))
            }
            placeholder="0901234567"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="seller-tax-code" className="text-sm font-medium">
            Mã số thuế (tùy chọn)
          </label>
          <Input
            id="seller-tax-code"
            name="taxCode"
            maxLength={50}
            value={values.taxCode}
            onChange={(e) =>
              setValues((prev) => ({ ...prev, taxCode: e.target.value }))
            }
            placeholder="0109876543"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="seller-store-name" className="text-sm font-medium">
            Tên cửa hàng hiển thị <span className="text-destructive">*</span>
          </label>
          <Input
            id="seller-store-name"
            name="storeName"
            required
            minLength={2}
            maxLength={255}
            value={values.storeName}
            onChange={(e) =>
              setValues((prev) => ({ ...prev, storeName: e.target.value }))
            }
            placeholder="Ví dụ: Minh An Fashion"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label
            htmlFor="seller-store-description"
            className="text-sm font-medium"
          >
            Mô tả cửa hàng (tùy chọn)
          </label>
          <textarea
            id="seller-store-description"
            name="storeDescription"
            rows={4}
            maxLength={2000}
            value={values.storeDescription}
            onChange={(e) =>
              setValues((prev) => ({
                ...prev,
                storeDescription: e.target.value,
              }))
            }
            placeholder="Giới thiệu ngắn về ngành hàng và cam kết của cửa hàng..."
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={isPending}
          data-testid="seller-register-submit"
        >
          {isPending ? "Đang gửi hồ sơ..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export default function SellerRegisterPage() {
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const [feedback, setFeedback] = useState<string | null>(null);

  const profileQuery = useQuery<SellerWithStore | null>({
    queryKey: ["seller", "me"],
    queryFn: async ({ signal }) => {
      try {
        return await api.get<SellerWithStore>("/sellers/me", { signal });
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 404 || error.code === "SELLER_NOT_FOUND")
        ) {
          return null;
        }
        throw error;
      }
    },
  });

  const registerMutation = useMutation({
    mutationFn: (payload: RegisterSellerInput) =>
      api.post<SellerWithStore>("/sellers/register", payload),
    onSuccess: (data) => {
      setFeedback("Đã gửi hồ sơ đăng ký người bán. Vui lòng chờ quản trị viên xét duyệt.");
      queryClient.setQueryData(["seller", "me"], data);
      void refreshUser();
    },
  });

  const resubmitMutation = useMutation({
    mutationFn: (payload: UpdateSellerProfileInput) =>
      api.patch<SellerWithStore>("/sellers/me", payload),
    onSuccess: (data) => {
      setFeedback("Đã cập nhật và gửi lại hồ sơ xét duyệt.");
      queryClient.setQueryData(["seller", "me"], data);
      void refreshUser();
    },
  });

  if (profileQuery.isLoading) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Đang tải thông tin hồ sơ người bán...
        </CardContent>
      </Card>
    );
  }

  if (profileQuery.isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-destructive">
            {profileQuery.error instanceof ApiError
              ? profileQuery.error.message
              : "Không thể tải hồ sơ người bán."}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void profileQuery.refetch()}
          >
            <RefreshCw className="size-3.5" />
            Thử lại
          </Button>
        </CardContent>
      </Card>
    );
  }

  const profile = profileQuery.data;

  // 1. Chưa đăng ký hồ sơ người bán
  if (!profile) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Store className="size-5" />
            </div>
            <div>
              <CardTitle>Đăng ký bán hàng cùng Marketplace</CardTitle>
              <CardDescription>
                Hoàn tất hồ sơ người bán và cửa hàng để bắt đầu kinh doanh trên
                sàn.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <SellerProfileForm
            mode="register"
            initialValues={{
              businessName: "",
              phone: "",
              taxCode: "",
              storeName: "",
              storeDescription: "",
            }}
            isPending={registerMutation.isPending}
            errorText={
              registerMutation.error instanceof ApiError
                ? registerMutation.error.message
                : registerMutation.isError
                  ? "Đăng ký người bán thất bại."
                  : null
            }
            submitLabel="Gửi hồ sơ đăng ký"
            onSubmit={(values) => {
              registerMutation.mutate({
                businessName: values.businessName.trim(),
                phone: values.phone.trim(),
                ...(values.taxCode.trim()
                  ? { taxCode: values.taxCode.trim() }
                  : {}),
                storeName: values.storeName.trim(),
                ...(values.storeDescription.trim()
                  ? { storeDescription: values.storeDescription.trim() }
                  : {}),
              });
            }}
          />
        </CardContent>
      </Card>
    );
  }

  const { seller, store } = profile;

  // 2. Đã được duyệt (APPROVED)
  if (seller.status === "APPROVED") {
    return (
      <Card data-testid="seller-status-approved">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-6 text-emerald-600" />
              <div>
                <CardTitle>Hồ sơ người bán đã được phê duyệt</CardTitle>
                <CardDescription>
                  Cửa hàng <strong>{store.name}</strong> đã sẵn sàng hoạt động.
                </CardDescription>
              </div>
            </div>
            <StatusBadge status={seller.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Tên cửa hàng</dt>
              <dd className="font-medium">{store.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Doanh nghiệp</dt>
              <dd className="font-medium">{seller.businessName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Số điện thoại</dt>
              <dd>{seller.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Ngày phê duyệt</dt>
              <dd>{formatDateTime(seller.approvedAt)}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              asChild
              data-testid="enter-seller-center-btn"
              onClick={() => {
                void refreshAccessToken().then(() => refreshUser());
              }}
            >
              <Link href="/seller">
                Vào Seller Center
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // 3. Đang chờ duyệt (PENDING)
  if (seller.status === "PENDING") {
    return (
      <Card data-testid="seller-status-pending">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Clock className="size-6 text-amber-600" />
              <div>
                <CardTitle>Hồ sơ đang chờ phê duyệt</CardTitle>
                <CardDescription>
                  Quản trị viên sẽ xem xét hồ sơ của bạn trong thời gian sớm nhất.
                </CardDescription>
              </div>
            </div>
            <StatusBadge status={seller.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {feedback ? (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
              {feedback}
            </div>
          ) : null}

          <dl className="grid gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Tên cửa hàng</dt>
              <dd className="font-medium">{store.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Doanh nghiệp</dt>
              <dd className="font-medium">{seller.businessName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Số điện thoại</dt>
              <dd>{seller.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Mã số thuế</dt>
              <dd>{seller.taxCode || "—"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Mô tả cửa hàng</dt>
              <dd className="whitespace-pre-line text-muted-foreground">
                {store.description || "—"}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              Gửi lúc: {formatDateTime(seller.createdAt)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={profileQuery.isFetching}
              onClick={() => void profileQuery.refetch()}
            >
              <RefreshCw className="size-3.5" />
              Kiểm tra lại trạng thái
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // 4. Bị từ chối (REJECTED) -> cho phép sửa và gửi lại
  if (seller.status === "REJECTED") {
    return (
      <Card data-testid="seller-status-rejected">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <XCircle className="size-6 text-destructive" />
              <div>
                <CardTitle>Hồ sơ bị từ chối — Cập nhật để gửi lại</CardTitle>
                <CardDescription>
                  Vui lòng chỉnh sửa theo lý do bên dưới và gửi lại để xét duyệt.
                </CardDescription>
              </div>
            </div>
            <StatusBadge status={seller.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {seller.rejectionReason ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
              <p className="font-medium">Lý do từ chối:</p>
              <p className="mt-1">{seller.rejectionReason}</p>
            </div>
          ) : null}

          <SellerProfileForm
            mode="resubmit"
            initialValues={{
              businessName: seller.businessName,
              phone: seller.phone,
              taxCode: seller.taxCode ?? "",
              storeName: store.name,
              storeDescription: store.description ?? "",
            }}
            isPending={resubmitMutation.isPending}
            errorText={
              resubmitMutation.error instanceof ApiError
                ? resubmitMutation.error.message
                : resubmitMutation.isError
                  ? "Không thể cập nhật hồ sơ."
                  : null
            }
            submitLabel="Cập nhật & Gửi lại xét duyệt"
            onSubmit={(values) => {
              resubmitMutation.mutate({
                businessName: values.businessName.trim(),
                phone: values.phone.trim(),
                taxCode: values.taxCode.trim() ? values.taxCode.trim() : null,
                storeName: values.storeName.trim(),
                storeDescription: values.storeDescription.trim()
                  ? values.storeDescription.trim()
                  : null,
              });
            }}
          />
        </CardContent>
      </Card>
    );
  }

  // 5. Đang bị tạm ngưng (SUSPENDED)
  return (
    <Card data-testid="seller-status-suspended">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-6 text-destructive" />
            <div>
              <CardTitle>Tài khoản người bán đang bị tạm ngưng</CardTitle>
              <CardDescription>
                Cửa hàng <strong>{store.name}</strong> tạm thời không thể hoạt
                động trên sàn.
              </CardDescription>
            </div>
          </div>
          <StatusBadge status={seller.status} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {seller.rejectionReason ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
            <p className="font-medium">Lý do tạm ngưng:</p>
            <p className="mt-1">{seller.rejectionReason}</p>
          </div>
        ) : null}
        <p className="text-sm text-muted-foreground">
          Vui lòng liên hệ quản trị viên để được hỗ trợ mở lại tài khoản bán
          hàng.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/">← Quay về trang chủ</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
