import type { ProductSort } from "@/types/shop";

/**
 * Tham số của `GET /products` suy ra từ URL trang danh sách. Dùng chung cho server (tải
 * trước trang đầu) và client (React Query): hai bên phải ra cùng một query key thì client
 * mới dùng lại dữ liệu server đã tải.
 */
export function catalogQuery(
  get: (key: string) => string | null,
  fixedStoreSlug?: string,
) {
  const number = (key: string) => {
    const value = get(key);
    return value ? Number(value) : undefined;
  };

  return {
    q: get("q") || undefined,
    categorySlug: get("categorySlug") || undefined,
    storeSlug: fixedStoreSlug || get("storeSlug") || undefined,
    minPrice: number("minPrice"),
    maxPrice: number("maxPrice"),
    minRating: number("minRating"),
    inStock: get("inStock") === "true" ? true : undefined,
    sort: (get("sort") as ProductSort | null) ?? "newest",
    page: Math.max(1, Number(get("page") ?? "1") || 1),
    limit: 12,
  };
}

export const catalogQueryKey = (query: ReturnType<typeof catalogQuery>) =>
  ["products", "list", query] as const;

export const CATEGORY_TREE_QUERY_KEY = ["categories", "tree"] as const;
