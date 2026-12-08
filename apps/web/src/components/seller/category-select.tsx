"use client";

import type { CategoryTreeItem } from "@/types/seller";

export interface LeafCategorySelectProps {
  id?: string;
  categories: CategoryTreeItem[];
  value: string;
  onChange: (categoryId: string) => void;
  disabled?: boolean;
  required?: boolean;
}

/**
 * Dropdown chỉ cho phép chọn danh mục lá (danh mục không có danh mục con),
 * phù hợp quy tắc backend `CATEGORY_NOT_LEAF`.
 */
export function LeafCategorySelect({
  id = "product-category",
  categories,
  value,
  onChange,
  disabled = false,
  required = true,
}: LeafCategorySelectProps) {
  return (
    <select
      id={id}
      name="categoryId"
      required={required}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
      data-testid="product-category-select"
    >
      <option value="">-- Chọn danh mục lá --</option>
      {categories.map((root) => {
        const activeChildren = (root.children ?? []).filter((c) => c.isActive);
        if (activeChildren.length > 0) {
          return (
            <optgroup key={root.id} label={root.name}>
              {activeChildren.map((child) => (
                <option key={child.id} value={child.id}>
                  {root.name} › {child.name}
                </option>
              ))}
            </optgroup>
          );
        }
        if (root.isActive) {
          return (
            <option key={root.id} value={root.id}>
              {root.name}
            </option>
          );
        }
        return null;
      })}
    </select>
  );
}
