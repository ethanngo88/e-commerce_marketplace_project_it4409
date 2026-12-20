import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { connection } from "next/server";
import { ProductsCatalog } from "@/components/shop/products-catalog";
import { api } from "@/lib/api";
import {
  catalogQuery,
  catalogQueryKey,
  CATEGORY_TREE_QUERY_KEY,
} from "@/lib/catalog-query";
import { visitorHeaders } from "@/lib/visitor-headers";
import type { CategoryTreeItem, ProductSummary } from "@/types/shop";

export type PageSearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Tải trước danh sách sản phẩm trên server để thẻ sản phẩm có sẵn trong HTML. Nếu để
 * trình duyệt tự tải, ảnh đầu tiên chỉ hiện sau chuỗi HTML → JavaScript → API, và LCP trên
 * 4G vượt 2,5 giây (NFR-02). API lỗi thì client tự tải lại và hiện trạng thái lỗi như cũ.
 */
export async function PrefetchedProductsCatalog({
  searchParams,
  fixedStoreSlug,
}: {
  searchParams: PageSearchParams;
  fixedStoreSlug?: string;
}) {
  const params = await searchParams;
  const get = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) ?? null;
  };
  const headers = await visitorHeaders();
  // Next.js dựng trước một phần trang ở mỗi request; TanStack Query gọi `Date.now()` khi lưu
  // kết quả nên phần đó báo lỗi vào log. Từ đây trở đi chỉ chạy cho request thật.
  await connection();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const requests = [
    queryClient.prefetchQuery({
      queryKey: CATEGORY_TREE_QUERY_KEY,
      queryFn: () =>
        api.get<CategoryTreeItem[]>("/categories", { next: { revalidate: 60 } }),
    }),
  ];
  // Danh sách theo shop đang theo dõi cần phiên đăng nhập, chỉ trình duyệt có.
  if (get("followed") !== "true") {
    const query = catalogQuery(get, fixedStoreSlug);
    requests.push(
      queryClient.prefetchQuery({
        queryKey: catalogQueryKey(query),
        queryFn: () =>
          api.getPage<ProductSummary>("/products", {
            query,
            headers,
            cache: "no-store",
          }),
      }),
    );
  }
  await Promise.all(requests);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ProductsCatalog fixedStoreSlug={fixedStoreSlug} />
    </HydrationBoundary>
  );
}
