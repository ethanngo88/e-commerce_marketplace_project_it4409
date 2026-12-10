import { Calendar, Package, Store } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductsCatalog } from "@/components/shop/products-catalog";
import { SafeImage } from "@/components/shop/safe-image";
import { Card, CardContent } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";
import type { StorePublic } from "@/types/shop";

async function StoreLoader({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let store: StorePublic | null = null;
  let offline = false;

  try {
    store = await api.get<StorePublic>(`/stores/${encodeURIComponent(slug)}`, {
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    offline = true;
  }

  if (offline || !store) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Không thể tải thông tin cửa hàng lúc này. Vui lòng thử lại sau.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <Card data-testid="store-header-card">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
            {store.logoUrl ? (
              <SafeImage src={store.logoUrl} alt={store.name} />
            ) : (
              <Store className="size-8 text-muted-foreground" />
            )}
          </div>
          <div className="flex-1 space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight">{store.name}</h1>
            {store.description ? (
              <p className="text-sm text-muted-foreground">
                {store.description}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-4 pt-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Package className="size-3.5" />
                {formatNumber(store.productCount)} sản phẩm đang bán
              </span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="size-3.5" />
                Tham gia từ {formatDate(store.createdAt)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Suspense
        fallback={
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="aspect-square animate-pulse rounded-xl bg-muted"
              />
            ))}
          </div>
        }
      >
        <ProductsCatalog fixedStoreSlug={store.slug} />
      </Suspense>
    </div>
  );
}

export default function StorePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-32 animate-pulse rounded-xl bg-muted" />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <StoreLoader params={params} />
    </Suspense>
  );
}
