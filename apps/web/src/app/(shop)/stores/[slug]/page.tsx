import type { Metadata } from "next";
import { Calendar, Package, Store } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import { StartChatButton } from "@/components/chat/start-chat-button";
import { FollowStoreButton } from "@/components/shop/follow-store-button";
import {
  PrefetchedProductsCatalog,
  type PageSearchParams,
} from "@/components/shop/prefetched-products-catalog";
import { SafeImage } from "@/components/shop/safe-image";
import { Card, CardContent } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";
import { SITE_NAME, metaDescription } from "@/lib/site";
import { visitorHeaders } from "@/lib/visitor-headers";
import type { StorePublic } from "@/types/shop";

interface StorePageProps {
  params: Promise<{ slug: string }>;
  searchParams: PageSearchParams;
}

type StoreResult =
  | { kind: "ok"; store: StorePublic }
  | { kind: "notFound" }
  | { kind: "error" };

/** Dùng chung một lời gọi API cho `generateMetadata` và phần render trang. */
const loadStore = cache(async (slug: string): Promise<StoreResult> => {
  try {
    const store = await api.get<StorePublic>(
      `/stores/${encodeURIComponent(slug)}`,
      { headers: await visitorHeaders(), cache: "no-store" },
    );
    return { kind: "ok", store };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return { kind: "notFound" };
    }
    return { kind: "error" };
  }
});

export async function generateMetadata({
  params,
}: StorePageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadStore(slug);

  if (result.kind !== "ok") {
    // Cửa hàng không tồn tại hoặc API lỗi: không lập chỉ mục trang rỗng.
    return { title: "Cửa hàng", robots: { index: false, follow: true } };
  }

  const { store } = result;
  const path = `/stores/${store.slug}`;
  const description = metaDescription(
    store.description,
    `Cửa hàng ${store.name} trên ${SITE_NAME}: ${store.productCount} sản phẩm đang bán.`,
  );

  return {
    title: store.name,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: store.name,
      description,
      url: path,
      images: store.logoUrl
        ? [{ url: store.logoUrl, alt: store.name }]
        : undefined,
    },
  };
}

async function StoreLoader({ params, searchParams }: StorePageProps) {
  const { slug } = await params;
  const result = await loadStore(slug);

  if (result.kind === "notFound") {
    notFound();
  }

  if (result.kind === "error") {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Không thể tải thông tin cửa hàng lúc này. Vui lòng thử lại sau.
        </CardContent>
      </Card>
    );
  }

  const store = result.store;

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
          <div className="flex flex-wrap items-start gap-2 sm:flex-col sm:items-end">
            <FollowStoreButton
              storeSlug={store.slug}
              initialFollowerCount={store.followerCount}
              showCount
              className="sm:items-end"
            />
            <StartChatButton storeId={store.id} storeSlug={store.slug} />
          </div>
        </CardContent>
      </Card>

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
        <PrefetchedProductsCatalog
          searchParams={searchParams}
          fixedStoreSlug={store.slug}
        />
      </Suspense>
    </div>
  );
}

export default function StorePage({ params, searchParams }: StorePageProps) {
  return (
    <Suspense
      fallback={
        // min-h-screen giữ footer ngoài khung nhìn, để nó không bị đẩy xuống khi nội dung
        // hiện ra (CLS).
        <div className="min-h-screen space-y-8">
          <div className="h-56 animate-pulse rounded-xl bg-muted sm:h-32" />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <StoreLoader params={params} searchParams={searchParams} />
    </Suspense>
  );
}
