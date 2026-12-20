"use client";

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
import type { CategoryTreeItem, SellerProductDetail } from "@/types/seller";

export function ProductGeneralInfoForm({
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
