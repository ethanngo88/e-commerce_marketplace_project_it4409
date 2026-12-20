"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FeedbackBanner, type Feedback } from "@/components/feedback-banner";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { ProductGeneralInfoForm } from "@/components/seller/product-editor/general-info-form";
import { ProductImagesCard } from "@/components/seller/product-editor/images-card";
import { ProductVariantsCard } from "@/components/seller/product-editor/variants-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { formatNumber, formatVnd } from "@/lib/format";
import type {
  CategoryTreeItem,
  ProductStatus,
  SellerProductDetail,
} from "@/types/seller";

function SellerProductDetailContent() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const productQuery = useQuery({
    queryKey: ["seller", "products", "detail", id],
    queryFn: ({ signal }) =>
      api.get<SellerProductDetail>(`/seller/products/${id}`, { signal }),
    enabled: Boolean(id),
  });

  const categoriesQuery = useQuery({
    queryKey: ["categories", "tree"],
    queryFn: ({ signal }) =>
      api.get<CategoryTreeItem[]>("/categories", { signal }),
  });

  function invalidateProductQueries() {
    void queryClient.invalidateQueries({
      queryKey: ["seller", "products", "detail", id],
    });
    void queryClient.invalidateQueries({ queryKey: ["seller", "products"] });
    void queryClient.invalidateQueries({ queryKey: ["seller", "inventory"] });
    void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
  }

  function onSaved(text: string) {
    invalidateProductQueries();
    setFeedback({ type: "success", text });
  }

  function onError(text: string) {
    setFeedback({ type: "error", text });
  }

  const updateInfoMutation = useMutation({
    mutationFn: (payload: {
      name: string;
      description: string | null;
      categoryId: string;
    }) => api.patch<SellerProductDetail>(`/seller/products/${id}`, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(["seller", "products", "detail", id], updated);
      onSaved("Đã lưu thông tin chung sản phẩm.");
    },
    onError: (err) => {
      onError(errorMessage(err, "Không thể cập nhật thông tin sản phẩm."));
    },
  });

  const statusMutation = useMutation({
    mutationFn: (nextStatus: "ACTIVE" | "HIDDEN") =>
      api.patch<{ id: string; status: ProductStatus }>(
        `/seller/products/${id}/status`,
        { status: nextStatus },
      ),
    onSuccess: (res) => {
      onSaved(
        res.status === "ACTIVE"
          ? "Đã đăng bán sản phẩm công khai."
          : "Đã ẩn sản phẩm.",
      );
    },
    onError: (err) => {
      onError(errorMessage(err, "Không thể đổi trạng thái sản phẩm."));
    },
  });

  if (productQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 animate-pulse rounded bg-muted" />
        <div className="h-48 animate-pulse rounded-xl bg-muted" />
        <div className="h-48 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (productQuery.isError || !productQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-destructive">
            {errorMessage(
              productQuery.error,
              "Không tìm thấy thông tin sản phẩm.",
            )}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/seller/products">← Quay lại danh sách sản phẩm</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const product = productQuery.data;
  const isBanned = product.status === "BANNED";
  const editorProps = { product, readOnly: isBanned, onSaved, onError };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link href="/seller/products">
              <ArrowLeft className="size-3.5" />
              Danh sách
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {product.name}
              </h1>
              <StatusBadge status={product.status} kind="product" />
            </div>
            <p className="text-xs text-muted-foreground">
              Giá từ {formatVnd(product.minPrice)} · Đã bán{" "}
              {formatNumber(product.soldCount)}
            </p>
          </div>
        </div>

        {!isBanned ? (
          <div className="flex flex-wrap gap-2">
            {product.status === "DRAFT" || product.status === "HIDDEN" ? (
              <Button
                type="button"
                disabled={statusMutation.isPending}
                onClick={() => statusMutation.mutate("ACTIVE")}
                data-testid="publish-product-btn"
              >
                <Eye className="size-4" />
                Đăng bán
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={statusMutation.isPending}
                onClick={() => statusMutation.mutate("HIDDEN")}
                data-testid="hide-product-btn"
              >
                <EyeOff className="size-4" />
                Ẩn sản phẩm
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {isBanned ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Sản phẩm này đã bị quản trị viên cấm bán. Bạn không thể chỉnh sửa hoặc
          mở bán lại sản phẩm này.
        </div>
      ) : null}

      {product.status === "DRAFT" ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          Sản phẩm đang ở trạng thái <strong>Bản nháp</strong>. Hãy đảm bảo sản
          phẩm có ít nhất 1 ảnh và 1 biến thể hoạt động rồi bấm{" "}
          <strong>Đăng bán</strong> để hiển thị tới khách hàng.
        </div>
      ) : null}

      <FeedbackBanner feedback={feedback} />

      <ProductGeneralInfoForm
        key={`${product.id}-${product.updatedAt}`}
        product={product}
        categories={categoriesQuery.data ?? []}
        disabled={isBanned}
        isSaving={updateInfoMutation.isPending}
        onSave={(payload) => updateInfoMutation.mutate(payload)}
      />

      <ProductImagesCard {...editorProps} />
      <ProductVariantsCard {...editorProps} />
    </div>
  );
}

export default function SellerProductDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded bg-muted" />
          <div className="h-48 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <SellerProductDetailContent />
    </Suspense>
  );
}
