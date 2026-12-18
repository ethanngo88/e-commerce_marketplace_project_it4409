"use client";

import { useQuery } from "@tanstack/react-query";
import { Filter, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { ProductCard } from "@/components/shop/product-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  CategoryTreeItem,
  ProductSort,
  ProductSummary,
} from "@/types/shop";

const SORT_OPTIONS: Array<{ value: ProductSort; label: string }> = [
  { value: "newest", label: "Mới nhất" },
  { value: "best_selling", label: "Bán chạy nhất" },
  { value: "rating", label: "Đánh giá cao" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
];

interface ProductsCatalogProps {
  fixedStoreSlug?: string;
}

export function ProductsCatalog({ fixedStoreSlug }: ProductsCatalogProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isAuthenticated, hasRole, status: authStatus } = useAuth();
  const canFilterFollowed =
    !fixedStoreSlug && isAuthenticated && hasRole("CUSTOMER");

  const q = searchParams.get("q") ?? "";
  const categorySlug = searchParams.get("categorySlug") ?? "";
  const minPriceParam = searchParams.get("minPrice") ?? "";
  const maxPriceParam = searchParams.get("maxPrice") ?? "";
  const minRatingParam = searchParams.get("minRating") ?? "";
  const inStockParam = searchParams.get("inStock") === "true";
  // `followed=true`: chỉ sản phẩm của các shop khách đang theo dõi (GET /follows/products).
  const followedParam = searchParams.get("followed") === "true";
  const followedOnly = followedParam && canFilterFollowed;
  const sortParam = (searchParams.get("sort") as ProductSort | null) ?? "newest";
  const pageParam = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [keywordDraft, setKeywordDraft] = useState<{
    source: string;
    value: string;
  }>({ source: q, value: q });
  const [minPriceDraft, setMinPriceDraft] = useState<{
    source: string;
    value: string;
  }>({ source: minPriceParam, value: minPriceParam });
  const [maxPriceDraft, setMaxPriceDraft] = useState<{
    source: string;
    value: string;
  }>({ source: maxPriceParam, value: maxPriceParam });
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const keywordInput =
    keywordDraft.source === q ? keywordDraft.value : q;
  const minPriceInput =
    minPriceDraft.source === minPriceParam ? minPriceDraft.value : minPriceParam;
  const maxPriceInput =
    maxPriceDraft.source === maxPriceParam ? maxPriceDraft.value : maxPriceParam;

  const categoriesQuery = useQuery({
    queryKey: ["categories", "tree"],
    queryFn: ({ signal }) => api.get<CategoryTreeItem[]>("/categories", { signal }),
    staleTime: 60_000,
  });

  const apiQuery = useMemo(
    () => ({
      q: q || undefined,
      categorySlug: categorySlug || undefined,
      storeSlug: fixedStoreSlug || searchParams.get("storeSlug") || undefined,
      minPrice: minPriceParam ? Number(minPriceParam) : undefined,
      maxPrice: maxPriceParam ? Number(maxPriceParam) : undefined,
      minRating: minRatingParam ? Number(minRatingParam) : undefined,
      inStock: inStockParam ? true : undefined,
      sort: sortParam,
      page: pageParam,
      limit: 12,
    }),
    [
      q,
      categorySlug,
      fixedStoreSlug,
      searchParams,
      minPriceParam,
      maxPriceParam,
      minRatingParam,
      inStockParam,
      sortParam,
      pageParam,
    ],
  );

  const productsQuery = useQuery({
    queryKey: followedOnly
      ? ["follows", "products", apiQuery]
      : ["products", "list", apiQuery],
    queryFn: ({ signal }) =>
      api.getPage<ProductSummary>(
        followedOnly ? "/follows/products" : "/products",
        { query: apiQuery, signal },
      ),
    // Link có `followed=true`: đợi biết đã đăng nhập chưa rồi mới chọn API.
    enabled: !followedParam || authStatus !== "loading",
  });

  function updateParams(
    updates: Record<string, string | undefined>,
    resetPage = true,
  ) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "") {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    if (resetPage) {
      next.delete("page");
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateParams({ q: keywordInput.trim() || undefined });
  }

  function handlePriceApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const min = minPriceInput.trim();
    const max = maxPriceInput.trim();
    updateParams({
      minPrice: min && /^\d+$/.test(min) ? min : undefined,
      maxPrice: max && /^\d+$/.test(max) ? max : undefined,
    });
  }

  function clearAllFilters() {
    setKeywordDraft({ source: "", value: "" });
    setMinPriceDraft({ source: "", value: "" });
    setMaxPriceDraft({ source: "", value: "" });
    router.push(pathname);
  }

  const hasActiveFilters = Boolean(
    q ||
      categorySlug ||
      minPriceParam ||
      maxPriceParam ||
      minRatingParam ||
      inStockParam ||
      followedOnly ||
      (sortParam && sortParam !== "newest"),
  );

  const categories = categoriesQuery.data ?? [];
  const products = productsQuery.data?.data ?? [];
  const meta = productsQuery.data?.meta;

  const filterSidebar = (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-sm font-semibold">Danh mục</h2>
        <div className="flex flex-col gap-1 text-sm">
          <button
            type="button"
            onClick={() => updateParams({ categorySlug: undefined })}
            className={cn(
              "rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-muted",
              !categorySlug && "bg-primary/10 font-medium text-primary",
            )}
            data-testid="filter-category-all"
          >
            Tất cả danh mục
          </button>
          {categories.map((parent) => (
            <div key={parent.id} className="space-y-0.5">
              <button
                type="button"
                onClick={() => updateParams({ categorySlug: parent.slug })}
                className={cn(
                  "w-full rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-muted",
                  categorySlug === parent.slug &&
                    "bg-primary/10 font-medium text-primary",
                )}
                data-testid={`filter-category-${parent.slug}`}
              >
                {parent.name}
              </button>
              {parent.children.length > 0 ? (
                <div className="ml-3 flex flex-col gap-0.5 border-l pl-2">
                  {parent.children.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => updateParams({ categorySlug: child.slug })}
                      className={cn(
                        "w-full rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-muted",
                        categorySlug === child.slug &&
                          "bg-primary/10 font-medium text-primary",
                      )}
                      data-testid={`filter-category-${child.slug}`}
                    >
                      {child.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={handlePriceApply} className="space-y-2 border-t pt-4">
        <h2 className="text-sm font-semibold">Khoảng giá (VND)</h2>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            placeholder="Từ"
            value={minPriceInput}
            onChange={(e) =>
              setMinPriceDraft({
                source: minPriceParam,
                value: e.target.value,
              })
            }
            className="h-8 text-xs"
            data-testid="filter-min-price"
          />
          <span className="text-muted-foreground">–</span>
          <Input
            type="number"
            min={0}
            placeholder="Đến"
            value={maxPriceInput}
            onChange={(e) =>
              setMaxPriceDraft({
                source: maxPriceParam,
                value: e.target.value,
              })
            }
            className="h-8 text-xs"
            data-testid="filter-max-price"
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="w-full"
          data-testid="filter-price-apply"
        >
          Áp dụng giá
        </Button>
      </form>

      <div className="space-y-2 border-t pt-4">
        <h2 className="text-sm font-semibold">Đánh giá</h2>
        <div className="flex flex-col gap-1">
          {[4, 3, 2, 1].map((rating) => {
            const active = minRatingParam === String(rating);
            return (
              <button
                key={rating}
                type="button"
                onClick={() =>
                  updateParams({
                    minRating: active ? undefined : String(rating),
                  })
                }
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-muted",
                  active && "bg-primary/10 font-medium text-primary",
                )}
                data-testid={`filter-rating-${rating}`}
              >
                <Star className="size-3.5 fill-amber-400 text-amber-400" />
                <span>Từ {rating} sao trở lên</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 border-t pt-4">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={inStockParam}
            onChange={(e) =>
              updateParams({ inStock: e.target.checked ? "true" : undefined })
            }
            className="size-4 rounded border-input accent-primary"
            data-testid="filter-in-stock"
          />
          <span>Chỉ hiện sản phẩm còn hàng</span>
        </label>
        {canFilterFollowed ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={followedOnly}
              onChange={(e) =>
                updateParams({ followed: e.target.checked ? "true" : undefined })
              }
              className="size-4 rounded border-input accent-primary"
              data-testid="filter-followed-stores"
            />
            <span>Chỉ shop đang theo dõi</span>
          </label>
        ) : null}
      </div>

      {hasActiveFilters ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearAllFilters}
          className="w-full text-destructive hover:text-destructive"
          data-testid="clear-filters-sidebar"
        >
          <X className="size-4" />
          Xóa tất cả lọc
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 md:flex-row md:items-center md:justify-between">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-1 items-center gap-2 md:max-w-md"
        >
          <Input
            type="search"
            value={keywordInput}
            onChange={(e) =>
              setKeywordDraft({ source: q, value: e.target.value })
            }
            placeholder="Tìm trong danh sách..."
            maxLength={100}
            className="h-9"
            data-testid="catalog-search-input"
          />
          <Button type="submit" size="sm" className="h-9 shrink-0">
            <Search className="size-4" />
            Tìm
          </Button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
          >
            <SlidersHorizontal className="size-4" />
            Bộ lọc
          </Button>

          <div className="flex items-center gap-2">
            <label
              htmlFor="catalog-sort"
              className="text-xs font-medium text-muted-foreground"
            >
              Sắp xếp:
            </label>
            <select
              id="catalog-sort"
              value={sortParam}
              onChange={(e) => updateParams({ sort: e.target.value })}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring"
              data-testid="catalog-sort-select"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {mobileFiltersOpen ? (
        <Card className="lg:hidden">
          <CardContent className="pt-4">{filterSidebar}</CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-6 lg:flex-row">
        <aside className="hidden w-64 shrink-0 lg:block">
          <Card>
            <CardContent className="pt-4">{filterSidebar}</CardContent>
          </Card>
        </aside>

        <div className="flex-1 space-y-6">
          {meta ? (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                Hiển thị <strong>{products.length}</strong> /{" "}
                <strong>{meta.total}</strong> sản phẩm
                {q ? (
                  <>
                    {" "}
                    cho từ khóa &ldquo;<strong>{q}</strong>&rdquo;
                  </>
                ) : null}
              </span>
            </div>
          ) : null}

          {productsQuery.isLoading ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Card key={i} className="gap-3 py-4">
                  <CardContent className="space-y-3 px-4">
                    <div className="aspect-square animate-pulse rounded-md bg-muted" />
                    <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : productsQuery.isError ? (
            <Card>
              <CardContent className="space-y-3 py-10 text-center">
                <p className="text-sm text-destructive">
                  {productsQuery.error.message}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void productsQuery.refetch()}
                >
                  Thử lại
                </Button>
              </CardContent>
            </Card>
          ) : products.length === 0 ? (
            <Card data-testid="catalog-empty-state">
              <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                <Filter className="size-10 text-muted-foreground/40" />
                <div className="space-y-1">
                  <p className="font-medium">Không tìm thấy sản phẩm phù hợp</p>
                  <p className="text-sm text-muted-foreground">
                    {followedOnly
                      ? "Các shop bạn theo dõi chưa có sản phẩm phù hợp. Thử bỏ lọc hoặc theo dõi thêm shop."
                      : "Thử thay đổi từ khóa hoặc xóa bộ lọc hiện tại."}
                  </p>
                </div>
                {hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={clearAllFilters}
                    data-testid="clear-filters-button"
                  >
                    Xóa tất cả lọc
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <>
              <div
                className="grid grid-cols-2 gap-4 md:grid-cols-3"
                data-testid="catalog-product-grid"
              >
                {products.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>

              {meta && meta.totalPages > 1 ? (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pageParam <= 1}
                    onClick={() =>
                      updateParams({ page: String(pageParam - 1) }, false)
                    }
                  >
                    Trước
                  </Button>
                  <span className="px-2 text-sm text-muted-foreground">
                    Trang {meta.page} / {meta.totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pageParam >= meta.totalPages}
                    onClick={() =>
                      updateParams({ page: String(pageParam + 1) }, false)
                    }
                  >
                    Sau
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
