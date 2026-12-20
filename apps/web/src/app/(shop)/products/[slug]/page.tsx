import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import { ProductDetailView } from "@/components/shop/product-detail-view";
import { Card, CardContent } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { SITE_NAME, metaDescription } from "@/lib/site";
import { visitorHeaders } from "@/lib/visitor-headers";
import type { ProductDetail } from "@/types/shop";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

type ProductResult =
  | { kind: "ok"; product: ProductDetail }
  | { kind: "notFound" }
  | { kind: "error" };

/**
 * `cache()` của React ghi nhớ kết quả trong phạm vi một request, nên
 * `generateMetadata` và phần render trang chỉ gọi API một lần.
 */
const loadProduct = cache(async (slug: string): Promise<ProductResult> => {
  try {
    const product = await api.get<ProductDetail>(
      `/products/${encodeURIComponent(slug)}`,
      { headers: await visitorHeaders(), cache: "no-store" },
    );
    return { kind: "ok", product };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return { kind: "notFound" };
    }
    return { kind: "error" };
  }
});

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadProduct(slug);

  if (result.kind !== "ok") {
    // Sản phẩm không tồn tại hoặc API lỗi: không để robot lập chỉ mục trang rỗng.
    // Phần thân trang gọi notFound() để hiện giao diện 404 tiếng Việt.
    return { title: "Sản phẩm", robots: { index: false, follow: true } };
  }

  const { product } = result;
  const path = `/products/${product.slug}`;
  const description = metaDescription(
    product.description,
    `${product.name} – bán bởi ${product.store.name} trên ${SITE_NAME}.`,
  );
  const image = product.images[0]?.url ?? product.thumbnailUrl;

  return {
    title: product.name,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: product.name,
      description,
      url: path,
      images: image ? [{ url: image, alt: product.name }] : undefined,
    },
  };
}

async function ProductDetailLoader({ params }: ProductPageProps) {
  const { slug } = await params;
  const result = await loadProduct(slug);

  if (result.kind === "notFound") {
    notFound();
  }

  if (result.kind === "error") {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Không thể tải thông tin sản phẩm lúc này. Vui lòng thử lại sau.
        </CardContent>
      </Card>
    );
  }

  return <ProductDetailView product={result.product} />;
}

export default function ProductDetailPage({ params }: ProductPageProps) {
  return (
    <Suspense
      fallback={
        // min-h-screen giữ footer ngoài khung nhìn, để nó không bị đẩy xuống khi nội dung
        // hiện ra (CLS).
        <div className="min-h-screen space-y-8">
          <div className="h-5 w-64 max-w-full animate-pulse rounded bg-muted" />
          <div className="grid gap-8 md:grid-cols-2">
            <div className="aspect-square animate-pulse rounded-xl bg-muted" />
            <div className="space-y-4">
              <div className="h-8 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-12 w-1/2 animate-pulse rounded bg-muted" />
              <div className="h-24 animate-pulse rounded bg-muted" />
            </div>
          </div>
        </div>
      }
    >
      <ProductDetailLoader params={params} />
    </Suspense>
  );
}
