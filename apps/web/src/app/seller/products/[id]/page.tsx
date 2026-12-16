"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight as ArrowMoveRight,
  Boxes,
  Eye,
  EyeOff,
  ImagePlus,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState, type ChangeEvent, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { LeafCategorySelect } from "@/components/seller/category-select";
import { Badge } from "@/components/ui/badge";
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
import { formatNumber, formatVnd } from "@/lib/format";
import type {
  CategoryTreeItem,
  ProductImageItem,
  ProductStatus,
  SellerInventoryUpdateResponse,
  SellerProductDetail,
  SellerProductVariant,
} from "@/types/seller";

const SKU_REGEX = /^[A-Za-z0-9-]+$/;
const MAX_IMAGES = 8;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function ProductGeneralInfoForm({
  product,
  categories,
  disabled,
  isSaving,
  onSave,
}: {
  product: SellerProductDetail;
  categories: CategoryTreeItem[];
  disabled: boolean;
  isSaving: boolean;
  onSave: (payload: {
    name: string;
    description: string | null;
    categoryId: string;
  }) => void;
}) {
  const [name, setName] = useState(product.name);
  const [categoryId, setCategoryId] = useState(product.category.id);
  const [description, setDescription] = useState(product.description ?? "");
  const [localError, setLocalError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    if (trimmedName.length < 5 || trimmedName.length > 200) {
      setLocalError("Tên sản phẩm phải dài 5–200 ký tự.");
      return;
    }
    if (!categoryId) {
      setLocalError("Vui lòng chọn danh mục lá.");
      return;
    }
    if (trimmedDesc.length > 10000) {
      setLocalError("Mô tả sản phẩm tối đa 10.000 ký tự.");
      return;
    }
    setLocalError(null);
    onSave({
      name: trimmedName,
      description: trimmedDesc ? trimmedDesc : null,
      categoryId,
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Thông tin chung</CardTitle>
        <CardDescription>
          Slug công khai: <code>{product.slug}</code>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {localError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {localError}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="edit-product-name" className="text-sm font-medium">
              Tên sản phẩm <span className="text-destructive">*</span>
            </label>
            <Input
              id="edit-product-name"
              required
              minLength={5}
              maxLength={200}
              disabled={disabled}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="product-category" className="text-sm font-medium">
              Danh mục <span className="text-destructive">*</span>
            </label>
            <LeafCategorySelect
              categories={categories}
              value={categoryId}
              onChange={setCategoryId}
              disabled={disabled}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-product-desc" className="text-sm font-medium">
              Mô tả chi tiết
            </label>
            <textarea
              id="edit-product-desc"
              rows={4}
              maxLength={10000}
              disabled={disabled}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={disabled || isSaving}
              data-testid="save-product-info-btn"
            >
              {isSaving ? "Đang lưu..." : "Lưu thông tin chung"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function SellerProductDetailContent() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "warning";
    text: string;
  } | null>(null);
  const [cloudinaryWarning, setCloudinaryWarning] = useState<string | null>(
    null,
  );

  // Dialog state for adding/editing variant
  const [variantDialog, setVariantDialog] = useState<{
    mode: "create" | "edit";
    variant?: SellerProductVariant;
  } | null>(null);
  const [vSku, setVSku] = useState("");
  const [vName, setVName] = useState("");
  const [vPrice, setVPrice] = useState("");
  const [vStock, setVStock] = useState("0");
  const [vActive, setVActive] = useState(true);
  const [vError, setVError] = useState<string | null>(null);

  // Dialog state for stock update
  const [stockDialog, setStockDialog] = useState<SellerProductVariant | null>(
    null,
  );
  const [stockQty, setStockQty] = useState("0");
  const [stockError, setStockError] = useState<string | null>(null);

  // Dialog state for deleting variant
  const [deleteVariantTarget, setDeleteVariantTarget] =
    useState<SellerProductVariant | null>(null);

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

  const updateInfoMutation = useMutation({
    mutationFn: (payload: {
      name: string;
      description: string | null;
      categoryId: string;
    }) => api.patch<SellerProductDetail>(`/seller/products/${id}`, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(["seller", "products", "detail", id], updated);
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã lưu thông tin chung sản phẩm." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật thông tin sản phẩm.",
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (nextStatus: "ACTIVE" | "HIDDEN") =>
      api.patch<{ id: string; status: ProductStatus }>(
        `/seller/products/${id}/status`,
        { status: nextStatus },
      ),
    onSuccess: (res) => {
      invalidateProductQueries();
      setFeedback({
        type: "success",
        text:
          res.status === "ACTIVE"
            ? "Đã đăng bán sản phẩm công khai."
            : "Đã ẩn sản phẩm.",
      });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể đổi trạng thái sản phẩm.",
      });
    },
  });

  const uploadImagesMutation = useMutation({
    mutationFn: (files: File[]) => {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }
      return api.post<ProductImageItem[]>(
        `/seller/products/${id}/images`,
        formData,
      );
    },
    onSuccess: () => {
      setCloudinaryWarning(null);
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã tải ảnh sản phẩm thành công." });
    },
    onError: (err) => {
      if (
        err instanceof ApiError &&
        (err.status === 503 || err.code === "SERVICE_UNAVAILABLE")
      ) {
        setCloudinaryWarning(
          "Dịch vụ lưu trữ ảnh (Cloudinary) chưa được cấu hình trên môi trường này (503). Bạn vẫn có thể tiếp tục chỉnh sửa thông tin, biến thể và tồn kho sản phẩm bình thường.",
        );
        return;
      }
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể tải ảnh sản phẩm lên.",
      });
    },
  });

  const reorderImagesMutation = useMutation({
    mutationFn: (imageIds: string[]) =>
      api.patch<ProductImageItem[]>(`/seller/products/${id}/images/order`, {
        imageIds,
      }),
    onSuccess: () => {
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã cập nhật thứ tự ảnh." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể sắp xếp lại thứ tự ảnh.",
      });
    },
  });

  const deleteImageMutation = useMutation({
    mutationFn: (imageId: string) =>
      api.delete(`/seller/products/${id}/images/${imageId}`),
    onSuccess: () => {
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã xóa ảnh sản phẩm." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể xóa ảnh sản phẩm.",
      });
    },
  });

  const saveVariantMutation = useMutation({
    mutationFn: async () => {
      if (!variantDialog) return;
      const sku = vSku.trim();
      const name = vName.trim();
      const price = Number(vPrice);
      if (variantDialog.mode === "create") {
        const stock = Number(vStock);
        return api.post<SellerProductVariant>(
          `/seller/products/${id}/variants`,
          { sku, name, price, stock },
        );
      }
      return api.patch<SellerProductVariant>(
        `/seller/products/${id}/variants/${variantDialog.variant!.id}`,
        { sku, name, price, isActive: vActive },
      );
    },
    onSuccess: () => {
      setVariantDialog(null);
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã lưu thông tin biến thể." });
    },
    onError: (err) => {
      setVError(
        err instanceof ApiError
          ? err.message
          : "Không thể lưu thông tin biến thể.",
      );
    },
  });

  const updateStockMutation = useMutation({
    mutationFn: ({
      variantId,
      quantity,
    }: {
      variantId: string;
      quantity: number;
    }) =>
      api.patch<SellerInventoryUpdateResponse>(
        `/seller/inventory/${variantId}`,
        { quantity },
      ),
    onSuccess: () => {
      setStockDialog(null);
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã cập nhật tồn kho biến thể." });
    },
    onError: (err) => {
      setStockError(
        err instanceof ApiError ? err.message : "Không thể cập nhật tồn kho.",
      );
    },
  });

  const deleteVariantMutation = useMutation({
    mutationFn: (variantId: string) =>
      api.delete(`/seller/products/${id}/variants/${variantId}`),
    onSuccess: () => {
      setDeleteVariantTarget(null);
      invalidateProductQueries();
      setFeedback({ type: "success", text: "Đã xóa biến thể." });
    },
    onError: (err) => {
      setDeleteVariantTarget(null);
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể xóa biến thể.",
      });
    },
  });

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    event.target.value = "";

    const currentCount = productQuery.data?.images.length ?? 0;
    if (currentCount + files.length > MAX_IMAGES) {
      setFeedback({
        type: "error",
        text: `Mỗi sản phẩm tối đa ${MAX_IMAGES} ảnh (hiện có ${currentCount} ảnh).`,
      });
      return;
    }

    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setFeedback({
          type: "error",
          text: `File "${file.name}" không phải định dạng JPEG, PNG hoặc WebP.`,
        });
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFeedback({
          type: "error",
          text: `File "${file.name}" vượt quá giới hạn 5MB.`,
        });
        return;
      }
    }

    uploadImagesMutation.mutate(files);
  }

  function moveImage(index: number, direction: -1 | 1) {
    const images = productQuery.data?.images ?? [];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    reorderImagesMutation.mutate(next.map((img) => img.id));
  }

  function openCreateVariant() {
    setVSku("");
    setVName("");
    setVPrice("");
    setVStock("10");
    setVActive(true);
    setVError(null);
    setVariantDialog({ mode: "create" });
  }

  function openEditVariant(variant: SellerProductVariant) {
    setVSku(variant.sku);
    setVName(variant.name);
    setVPrice(String(variant.price));
    setVStock(String(variant.stock));
    setVActive(variant.isActive);
    setVError(null);
    setVariantDialog({ mode: "edit", variant });
  }

  function handleSaveVariant() {
    const sku = vSku.trim();
    const name = vName.trim();
    const price = Number(vPrice);
    const stock = Number(vStock);

    if (!sku || sku.length > 50 || !SKU_REGEX.test(sku)) {
      setVError("SKU dài 1–50 ký tự, chỉ gồm chữ, số và dấu gạch ngang.");
      return;
    }
    if (!name || name.length > 255) {
      setVError("Tên biến thể phải dài 1–255 ký tự.");
      return;
    }
    if (!Number.isInteger(price) || price < 1000 || price > 500_000_000) {
      setVError("Giá biến thể phải là số nguyên từ 1.000đ đến 500.000.000đ.");
      return;
    }
    if (
      variantDialog?.mode === "create" &&
      (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000)
    ) {
      setVError("Tồn kho phải là số nguyên từ 0 đến 1.000.000.");
      return;
    }

    setVError(null);
    saveVariantMutation.mutate();
  }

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
            {productQuery.error instanceof ApiError
              ? productQuery.error.message
              : "Không tìm thấy thông tin sản phẩm."}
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
              <StatusBadge status={product.status} />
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
          Sản phẩm này đã bị quản trị viên cấm bán (BANNED). Bạn không thể
          chỉnh sửa hoặc mở bán lại sản phẩm này.
        </div>
      ) : null}

      {product.status === "DRAFT" ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          Sản phẩm đang ở trạng thái <strong>Bản nháp (DRAFT)</strong>. Hãy đảm
          bảo sản phẩm có ít nhất 1 ảnh và 1 biến thể hoạt động rồi bấm{" "}
          <strong>Đăng bán</strong> để hiển thị tới khách hàng.
        </div>
      ) : null}

      {feedback ? (
        <div
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : feedback.type === "warning"
                ? "rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
                : "rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Thông tin chung */}
      <ProductGeneralInfoForm
        key={`${product.id}-${product.updatedAt}`}
        product={product}
        categories={categoriesQuery.data ?? []}
        disabled={isBanned}
        isSaving={updateInfoMutation.isPending}
        onSave={(payload) => updateInfoMutation.mutate(payload)}
      />

      {/* Hình ảnh sản phẩm */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>
              Hình ảnh sản phẩm ({product.images.length}/{MAX_IMAGES})
            </CardTitle>
            <CardDescription>
              JPEG, PNG hoặc WebP tối đa 5MB. Ảnh đầu tiên là ảnh đại diện.
            </CardDescription>
          </div>
          {!isBanned && product.images.length < MAX_IMAGES ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted">
              <ImagePlus className="size-4" />
              <span>
                {uploadImagesMutation.isPending
                  ? "Đang tải lên..."
                  : "Tải ảnh lên"}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={uploadImagesMutation.isPending}
                onChange={handleFileChange}
                className="sr-only"
                data-testid="product-image-upload-input"
              />
            </label>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3">
          {cloudinaryWarning ? (
            <div
              data-testid="cloudinary-unavailable-notice"
              className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              {cloudinaryWarning}
            </div>
          ) : null}

          {product.images.length === 0 ? (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              Chưa có hình ảnh nào. Tải lên ít nhất 1 ảnh trước khi đăng bán.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {product.images.map((img, idx) => (
                <div
                  key={img.id}
                  className="group relative overflow-hidden rounded-xl border bg-muted/20"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={`${product.name} - ảnh ${idx + 1}`}
                    className="aspect-square w-full object-cover"
                  />
                  {idx === 0 ? (
                    <Badge className="absolute top-2 left-2 text-[10px]">
                      Ảnh đại diện
                    </Badge>
                  ) : null}
                  {!isBanned ? (
                    <div className="flex items-center justify-between gap-1 border-t bg-card p-1.5">
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={
                            idx === 0 || reorderImagesMutation.isPending
                          }
                          aria-label="Chuyển sang trái"
                          onClick={() => moveImage(idx, -1)}
                        >
                          <ArrowLeft className="size-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={
                            idx === product.images.length - 1 ||
                            reorderImagesMutation.isPending
                          }
                          aria-label="Chuyển sang phải"
                          onClick={() => moveImage(idx, 1)}
                        >
                          <ArrowMoveRight className="size-3" />
                        </Button>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={deleteImageMutation.isPending}
                        aria-label="Xóa ảnh"
                        onClick={() => deleteImageMutation.mutate(img.id)}
                      >
                        <Trash2 className="size-3 text-destructive" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Biến thể & Tồn kho */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Biến thể & Tồn kho ({product.variants.length}/30)</CardTitle>
            <CardDescription>
              Cập nhật giá bán, SKU, trạng thái bật/tắt hoặc số lượng tồn kho
              của từng biến thể.
            </CardDescription>
          </div>
          {!isBanned && product.variants.length < 30 ? (
            <Button
              type="button"
              size="sm"
              onClick={openCreateVariant}
              data-testid="add-variant-btn"
            >
              <Plus className="size-3.5" />
              Thêm biến thể
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-xs font-medium text-muted-foreground">
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">Tên biến thể</th>
                  <th className="px-3 py-2.5">Giá bán</th>
                  <th className="px-3 py-2.5">Tồn kho</th>
                  <th className="px-3 py-2.5">Trạng thái</th>
                  <th className="px-3 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {product.variants.map((variant) => (
                  <tr key={variant.id} className="hover:bg-muted/20">
                    <td className="px-3 py-2.5 font-mono text-xs">
                      {variant.sku}
                    </td>
                    <td className="px-3 py-2.5 font-medium">{variant.name}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {formatVnd(variant.price)}
                    </td>
                    <td className="px-3 py-2.5 font-medium">
                      {formatNumber(variant.stock)}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge
                        status={variant.isActive ? "ACTIVE" : "HIDDEN"}
                        label={variant.isActive ? "Đang bật" : "Đang tắt"}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {!isBanned ? (
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              setStockDialog(variant);
                              setStockQty(String(variant.stock));
                              setStockError(null);
                            }}
                            data-testid={`update-stock-${variant.sku}`}
                          >
                            <Boxes className="size-3" />
                            Kho
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => openEditVariant(variant)}
                            data-testid={`edit-variant-${variant.sku}`}
                          >
                            <Pencil className="size-3" />
                            Sửa
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Xóa biến thể ${variant.name}`}
                            onClick={() => setDeleteVariantTarget(variant)}
                          >
                            <Trash2 className="size-3 text-destructive" />
                          </Button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Dialog thêm/sửa biến thể */}
      <ActionDialog
        open={variantDialog !== null}
        title={
          variantDialog?.mode === "create"
            ? "Thêm biến thể mới"
            : `Chỉnh sửa biến thể ${variantDialog?.variant?.sku ?? ""}`
        }
        onClose={() => setVariantDialog(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setVariantDialog(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={saveVariantMutation.isPending}
              onClick={handleSaveVariant}
              data-testid="save-variant-submit"
            >
              {saveVariantMutation.isPending ? "Đang lưu..." : "Lưu biến thể"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {vError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {vError}
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="modal-v-sku" className="text-sm font-medium">
              SKU <span className="text-destructive">*</span>
            </label>
            <Input
              id="modal-v-sku"
              value={vSku}
              onChange={(e) => setVSku(e.target.value)}
              placeholder="VD: AT-XANH-M"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="modal-v-name" className="text-sm font-medium">
              Tên biến thể <span className="text-destructive">*</span>
            </label>
            <Input
              id="modal-v-name"
              value={vName}
              onChange={(e) => setVName(e.target.value)}
              placeholder="VD: Xanh / M"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="modal-v-price" className="text-sm font-medium">
              Giá bán (VND) <span className="text-destructive">*</span>
            </label>
            <Input
              id="modal-v-price"
              type="number"
              min={1000}
              max={500000000}
              value={vPrice}
              onChange={(e) => setVPrice(e.target.value)}
            />
          </div>

          {variantDialog?.mode === "create" ? (
            <div className="space-y-1">
              <label htmlFor="modal-v-stock" className="text-sm font-medium">
                Tồn kho ban đầu <span className="text-destructive">*</span>
              </label>
              <Input
                id="modal-v-stock"
                type="number"
                min={0}
                max={1000000}
                value={vStock}
                onChange={(e) => setVStock(e.target.value)}
              />
            </div>
          ) : (
            <label className="flex items-center gap-2 pt-1 text-sm">
              <input
                type="checkbox"
                checked={vActive}
                onChange={(e) => setVActive(e.target.checked)}
                className="size-4 rounded border-input"
              />
              Bật bán biến thể này
            </label>
          )}
        </div>
      </ActionDialog>

      {/* Dialog cập nhật tồn kho biến thể */}
      <ActionDialog
        open={stockDialog !== null}
        title="Cập nhật tồn kho"
        description={
          stockDialog
            ? `${stockDialog.name} (SKU: ${stockDialog.sku})`
            : undefined
        }
        onClose={() => setStockDialog(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStockDialog(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={updateStockMutation.isPending}
              onClick={() => {
                if (!stockDialog) return;
                const qty = Number(stockQty);
                if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) {
                  setStockError(
                    "Số lượng tồn kho phải là số nguyên từ 0 đến 1.000.000.",
                  );
                  return;
                }
                setStockError(null);
                updateStockMutation.mutate({
                  variantId: stockDialog.id,
                  quantity: qty,
                });
              }}
              data-testid="save-variant-stock-submit"
            >
              {updateStockMutation.isPending ? "Đang lưu..." : "Lưu tồn kho"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {stockError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {stockError}
            </div>
          ) : null}
          <label htmlFor="modal-stock-qty" className="text-sm font-medium">
            Số lượng tồn kho mới
          </label>
          <Input
            id="modal-stock-qty"
            type="number"
            min={0}
            max={1000000}
            value={stockQty}
            onChange={(e) => setStockQty(e.target.value)}
          />
        </div>
      </ActionDialog>

      {/* Dialog xóa biến thể */}
      <ActionDialog
        open={deleteVariantTarget !== null}
        title="Xác nhận xóa biến thể"
        description={
          deleteVariantTarget
            ? `Xóa biến thể "${deleteVariantTarget.name}" (${deleteVariantTarget.sku})? Nếu biến thể đã từng có đơn hàng, hãy tắt trạng thái bán thay vì xóa.`
            : undefined
        }
        onClose={() => setDeleteVariantTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteVariantTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteVariantMutation.isPending}
              onClick={() => {
                if (deleteVariantTarget) {
                  deleteVariantMutation.mutate(deleteVariantTarget.id);
                }
              }}
            >
              {deleteVariantMutation.isPending ? "Đang xóa..." : "Xóa"}
            </Button>
          </>
        }
      />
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
