import type { Metadata } from "next";
import { ArrowRight, ShieldCheck, Store, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ProductCard } from "@/components/shop/product-card";
import { PromoBanner } from "@/components/shop/promo-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import { DEFAULT_BANNERS } from "@/lib/default-banners";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { visitorHeaders } from "@/lib/visitor-headers";
import type { PublicBanner } from "@/types/admin";
import type { CategoryTreeItem, ProductSummary } from "@/types/shop";

export const metadata: Metadata = {
  // Tiêu đề trang chủ không dùng template "%s | Marketplace" của root layout.
  title: { absolute: `${SITE_NAME} – Mua sắm từ nhiều cửa hàng, thanh toán một lần` },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: `${SITE_NAME} – Mua sắm từ nhiều cửa hàng, thanh toán một lần`,
    description: SITE_DESCRIPTION,
    url: "/",
  },
};

/** Banner do Admin quản lý; API lỗi thì dùng bộ banner mặc định để trang chủ không trống. */
async function HomePromo() {
  let banners: PublicBanner[];
  try {
    banners = await api.get<PublicBanner[]>("/banners", {
      headers: await visitorHeaders(),
      cache: "no-store",
    });
  } catch {
    banners = DEFAULT_BANNERS;
  }
  return <PromoBanner banners={banners} />;
}

function PromoSkeleton() {
  return <div className="h-72 animate-pulse rounded-2xl bg-muted md:h-64" />;
}

async function HomeCategories() {
  let categories: CategoryTreeItem[] = [];
  let offline = false;

  try {
    categories = await api.get<CategoryTreeItem[]>("/categories", {
      cache: "no-store",
    });
  } catch {
    offline = true;
  }

  if (offline) {
    return (
      <p className="text-sm text-muted-foreground">
        Không thể tải danh mục lúc này. Vui lòng thử lại sau.
      </p>
    );
  }

  if (categories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Chưa có danh mục nào.</p>
    );
  }

  return (
    <div
      className="flex flex-wrap gap-2"
      data-testid="home-categories"
    >
      {categories.map((cat) => (
        <Link
          key={cat.id}
          href={`/products?categorySlug=${encodeURIComponent(cat.slug)}`}
          className="inline-flex items-center rounded-full border bg-background px-4 py-1.5 text-sm font-medium transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary"
        >
          {cat.name}
        </Link>
      ))}
    </div>
  );
}

async function HomeLatestProducts() {
  let products: ProductSummary[] = [];
  let offline = false;

  try {
    const page = await api.getPage<ProductSummary>("/products", {
      query: { sort: "newest", limit: 8, page: 1 },
      headers: await visitorHeaders(),
      cache: "no-store",
    });
    products = page.data;
  } catch {
    offline = true;
  }

  if (offline) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Không kết nối được máy chủ sản phẩm. Vui lòng tải lại trang sau.
        </CardContent>
      </Card>
    );
  }

  if (products.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Hiện chưa có sản phẩm nào được đăng bán.
        </CardContent>
      </Card>
    );
  }

  return (
    <div
      className="grid grid-cols-2 gap-4 md:grid-cols-4"
      data-testid="home-latest-products"
    >
      {products.map((product, index) => (
        <ProductCard
          key={product.id}
          product={product}
          priority={index < 4}
        />
      ))}
    </div>
  );
}

function CategoriesSkeleton() {
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className="h-8 w-28 animate-pulse rounded-full bg-muted"
        />
      ))}
    </div>
  );
}

function ProductsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {Array.from({ length: 8 }, (_, index) => (
        <Card key={index} className="gap-3 py-4">
          <CardContent className="flex flex-col gap-3 px-4">
            <div className="aspect-square animate-pulse rounded-md bg-muted" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="flex flex-col gap-10">
      <section className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/10 via-background to-muted px-6 py-10 md:px-10 md:py-14">
        <div className="max-w-2xl space-y-4">
          <Badge variant="secondary" className="px-3 py-1">
            Nhiều người bán, một giỏ hàng
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
            Mua sắm từ nhiều cửa hàng, thanh toán một lần
          </h1>
          <p className="text-sm text-muted-foreground md:text-base">
            Khám phá hàng trăm sản phẩm từ các nhà bán hàng uy tín, tách đơn
            theo từng cửa hàng và theo dõi giao nhận minh bạch.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild size="lg">
              <Link href="/products" data-testid="home-explore-button">
                Khám phá sản phẩm
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/seller">Bán hàng cùng Marketplace</Link>
            </Button>
          </div>
        </div>

        <div className="mt-8 grid gap-3 border-t pt-6 text-xs text-muted-foreground sm:grid-cols-3 md:text-sm">
          <div className="flex items-center gap-2">
            <Store className="size-4 shrink-0 text-primary" />
            <span>Cửa hàng được kiểm duyệt</span>
          </div>
          <div className="flex items-center gap-2">
            <Truck className="size-4 shrink-0 text-primary" />
            <span>Theo dõi từng kiện hàng riêng biệt</span>
          </div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-primary" />
            <span>Thanh toán COD & VNPay an toàn</span>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold tracking-tight">Danh mục nổi bật</h2>
          <Link
            href="/products"
            className="text-sm font-medium text-primary hover:underline"
          >
            Xem tất cả
          </Link>
        </div>
        <Suspense fallback={<CategoriesSkeleton />}>
          <HomeCategories />
        </Suspense>
      </section>

      <Suspense fallback={<PromoSkeleton />}>
        <HomePromo />
      </Suspense>

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold tracking-tight">Sản phẩm mới nhất</h2>
          <Link
            href="/products?sort=newest"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Xem thêm
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <Suspense fallback={<ProductsSkeleton />}>
          <HomeLatestProducts />
        </Suspense>
      </section>
    </div>
  );
}
