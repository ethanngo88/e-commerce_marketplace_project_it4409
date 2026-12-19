"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LeafCategorySelect } from "@/components/seller/category-select";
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
import type { CategoryTreeItem, SellerProductDetail } from "@/types/seller";

const SKU_REGEX = /^[A-Za-z0-9-]+$/;

interface VariantDraft {
  key: string;
  sku: string;
  name: string;
  price: string;
  stock: string;
}

function createEmptyVariant(index: number): VariantDraft {
  return {
    key: `${Date.now()}-${index}`,
    sku: "",
    name: index === 0 ? "Mặc định" : "",
    price: "",
    stock: "10",
  };
}

export default function NewSellerProductPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [variants, setVariants] = useState<VariantDraft[]>([
    createEmptyVariant(0),
  ]);
  const [clientError, setClientError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ["categories", "tree"],
    queryFn: ({ signal }) =>
      api.get<CategoryTreeItem[]>("/categories", { signal }),
  });

  const createMutation = useMutation({
    mutationFn: (payload: {
      name: string;
      description?: string;
      categoryId: string;
      variants: Array<{
        sku: string;
        name: string;
        price: number;
        stock: number;
      }>;
    }) => api.post<SellerProductDetail>("/seller/products", payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["seller", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
      router.push(`/seller/products/${created.id}?created=1`);
    },
  });

  function updateVariant(index: number, patch: Partial<VariantDraft>) {
    setVariants((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  function addVariant() {
    if (variants.length >= 30) return;
    setVariants((prev) => [...prev, createEmptyVariant(prev.length)]);
  }

  function removeVariant(index: number) {
    if (variants.length <= 1) return;
    setVariants((prev) => prev.filter((_, idx) => idx !== index));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();

    if (trimmedName.length < 5 || trimmedName.length > 200) {
      setClientError("Tên sản phẩm phải dài 5–200 ký tự.");
      return;
    }
    if (!categoryId) {
      setClientError("Vui lòng chọn danh mục lá cho sản phẩm.");
      return;
    }
    if (trimmedDesc.length > 10000) {
      setClientError("Mô tả sản phẩm tối đa 10.000 ký tự.");
      return;
    }

    const parsedVariants: Array<{
      sku: string;
      name: string;
      price: number;
      stock: number;
    }> = [];
    const seenSkus = new Set<string>();

    for (let i = 0; i < variants.length; i++) {
      const v = variants[i];
      const sku = v.sku.trim();
      const vName = v.name.trim();
      const price = Number(v.price);
      const stock = Number(v.stock);

      if (!sku || sku.length > 50 || !SKU_REGEX.test(sku)) {
        setClientError(
          `Biến thể #${i + 1}: SKU dài 1–50 ký tự, chỉ gồm chữ, số và dấu gạch ngang (-).`,
        );
        return;
      }
      if (seenSkus.has(sku)) {
        setClientError(`SKU "${sku}" bị trùng giữa các biến thể.`);
        return;
      }
      seenSkus.add(sku);

      if (!vName || vName.length > 255) {
        setClientError(
          `Biến thể #${i + 1}: Tên biến thể phải dài 1–255 ký tự.`,
        );
        return;
      }
      if (!Number.isInteger(price) || price < 1000 || price > 500_000_000) {
        setClientError(
          `Biến thể #${i + 1}: Giá phải là số nguyên từ 1.000đ đến 500.000.000đ.`,
        );
        return;
      }
      if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) {
        setClientError(
          `Biến thể #${i + 1}: Tồn kho phải là số nguyên từ 0 đến 1.000.000.`,
        );
        return;
      }
      parsedVariants.push({ sku, name: vName, price, stock });
    }

    setClientError(null);
    createMutation.mutate({
      name: trimmedName,
      ...(trimmedDesc ? { description: trimmedDesc } : {}),
      categoryId,
      variants: parsedVariants,
    });
  }

  const errorMessage =
    clientError ??
    (createMutation.error instanceof ApiError
      ? createMutation.error.message
      : createMutation.isError
        ? "Không thể tạo sản phẩm."
        : null);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="outline" size="sm">
          <Link href="/seller/products">
            <ArrowLeft className="size-3.5" />
            Quay lại
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Thêm sản phẩm mới
          </h1>
          <p className="text-sm text-muted-foreground">
            Bước 1: Tạo bản nháp và khai báo biến thể. Sau khi lưu, bạn có thể
            tải ảnh và bấm Đăng bán.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
          >
            {errorMessage}
          </div>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Thông tin cơ bản</CardTitle>
            <CardDescription>
              Sản phẩm mới sẽ ở trạng thái DRAFT cho tới khi có ít nhất 1 ảnh và
              được bấm Đăng bán.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="product-name" className="text-sm font-medium">
                Tên sản phẩm <span className="text-destructive">*</span>
              </label>
              <Input
                id="product-name"
                name="name"
                required
                minLength={5}
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ví dụ: Áo thun cotton nam form rộng"
                data-testid="product-name-input"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="product-category" className="text-sm font-medium">
                Danh mục <span className="text-destructive">*</span>
              </label>
              <LeafCategorySelect
                categories={categoriesQuery.data ?? []}
                value={categoryId}
                onChange={setCategoryId}
                disabled={categoriesQuery.isLoading}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="product-description"
                className="text-sm font-medium"
              >
                Mô tả chi tiết
              </label>
              <textarea
                id="product-description"
                name="description"
                rows={4}
                maxLength={10000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Chất liệu, hướng dẫn bảo quản, kích thước..."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                data-testid="product-description-input"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Biến thể & Tồn kho ban đầu</CardTitle>
              <CardDescription>
                Mỗi sản phẩm cần 1–30 biến thể (nếu không phân loại, giữ 1 biến
                thể mặc định).
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={variants.length >= 30}
              onClick={addVariant}
              data-testid="add-variant-row-btn"
            >
              <Plus className="size-3.5" />
              Thêm biến thể
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {variants.map((variant, index) => (
              <div
                key={variant.key}
                className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-12"
              >
                <div className="space-y-1 sm:col-span-3">
                  <label
                    htmlFor={`variant-sku-${index}`}
                    className="text-xs font-medium"
                  >
                    SKU <span className="text-destructive">*</span>
                  </label>
                  <Input
                    id={`variant-sku-${index}`}
                    required
                    value={variant.sku}
                    onChange={(e) =>
                      updateVariant(index, { sku: e.target.value })
                    }
                    placeholder="VD: AT-DO-L"
                    data-testid={`variant-sku-${index}`}
                  />
                </div>
                <div className="space-y-1 sm:col-span-3">
                  <label
                    htmlFor={`variant-name-${index}`}
                    className="text-xs font-medium"
                  >
                    Tên biến thể <span className="text-destructive">*</span>
                  </label>
                  <Input
                    id={`variant-name-${index}`}
                    required
                    value={variant.name}
                    onChange={(e) =>
                      updateVariant(index, { name: e.target.value })
                    }
                    placeholder="VD: Đỏ / L"
                    data-testid={`variant-name-${index}`}
                  />
                </div>
                <div className="space-y-1 sm:col-span-3">
                  <label
                    htmlFor={`variant-price-${index}`}
                    className="text-xs font-medium"
                  >
                    Giá (VND) <span className="text-destructive">*</span>
                  </label>
                  <Input
                    id={`variant-price-${index}`}
                    type="number"
                    required
                    min={1000}
                    max={500000000}
                    step={1}
                    value={variant.price}
                    onChange={(e) =>
                      updateVariant(index, { price: e.target.value })
                    }
                    placeholder="150000"
                    data-testid={`variant-price-${index}`}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label
                    htmlFor={`variant-stock-${index}`}
                    className="text-xs font-medium"
                  >
                    Tồn kho <span className="text-destructive">*</span>
                  </label>
                  <Input
                    id={`variant-stock-${index}`}
                    type="number"
                    required
                    min={0}
                    max={1000000}
                    step={1}
                    value={variant.stock}
                    onChange={(e) =>
                      updateVariant(index, { stock: e.target.value })
                    }
                    data-testid={`variant-stock-${index}`}
                  />
                </div>
                <div className="flex items-end justify-end sm:col-span-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={variants.length <= 1}
                    aria-label="Xóa biến thể"
                    onClick={() => removeVariant(index)}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button asChild variant="outline">
            <Link href="/seller/products">Hủy</Link>
          </Button>
          <Button
            type="submit"
            disabled={createMutation.isPending}
            data-testid="create-product-submit"
          >
            {createMutation.isPending
              ? "Đang lưu..."
              : "Lưu sản phẩm (Bản nháp)"}
          </Button>
        </div>
      </form>
    </div>
  );
}
