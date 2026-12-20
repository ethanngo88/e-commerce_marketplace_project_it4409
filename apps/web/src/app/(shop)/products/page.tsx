import type { Metadata } from "next";
import { Suspense } from "react";
import {
  PrefetchedProductsCatalog,
  type PageSearchParams,
} from "@/components/shop/prefetched-products-catalog";

export const metadata: Metadata = {
  title: "Sản phẩm",
};

export default function ProductsPage({
  searchParams,
}: {
  searchParams: PageSearchParams;
}) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Tất cả sản phẩm</h1>
        <p className="text-sm text-muted-foreground">
          Tìm kiếm và lọc sản phẩm theo danh mục, khoảng giá và đánh giá.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="grid min-h-screen grid-cols-2 gap-4 md:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="aspect-square animate-pulse rounded-xl bg-muted"
              />
            ))}
          </div>
        }
      >
        <PrefetchedProductsCatalog searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
