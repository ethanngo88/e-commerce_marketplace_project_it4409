import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductDetailView } from "@/components/shop/product-detail-view";
import { Card, CardContent } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import type { ProductDetail } from "@/types/shop";

async function ProductDetailLoader({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let product: ProductDetail | null = null;
  let offline = false;

  try {
    product = await api.get<ProductDetail>(
      `/products/${encodeURIComponent(slug)}`,
      { cache: "no-store" },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    offline = true;
  }

  if (offline || !product) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Không thể tải thông tin sản phẩm lúc này. Vui lòng thử lại sau.
        </CardContent>
      </Card>
    );
  }

  return <ProductDetailView product={product} />;
}

export default function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="grid gap-8 md:grid-cols-2">
          <div className="aspect-square animate-pulse rounded-xl bg-muted" />
          <div className="space-y-4">
            <div className="h-8 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-12 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-24 animate-pulse rounded bg-muted" />
          </div>
        </div>
      }
    >
      <ProductDetailLoader params={params} />
    </Suspense>
  );
}
