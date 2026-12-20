import { Star } from "lucide-react";
import Link from "next/link";
import { SafeImage } from "@/components/shop/safe-image";
import { Card, CardContent } from "@/components/ui/card";
import { formatNumber, formatVnd } from "@/lib/format";
import type { ProductSummary } from "@/types/shop";

interface ProductCardProps {
  product: ProductSummary;
  /** Đặt cho vài thẻ đầu của lưới: ảnh được preload để cải thiện LCP (NFR-02). */
  priority?: boolean;
}

export function ProductCard({ product, priority }: ProductCardProps) {
  return (
    <Card
      className="group overflow-hidden py-0 transition-shadow hover:shadow-md"
      data-testid={`product-card-${product.slug}`}
    >
      <Link
        href={`/products/${product.slug}`}
        className="relative block aspect-square w-full overflow-hidden bg-muted"
      >
        <SafeImage
          src={product.thumbnailUrl}
          alt={product.name}
          className="transition-transform duration-300 group-hover:scale-105"
          sizes="(min-width: 1280px) 296px, (min-width: 768px) 33vw, 50vw"
          priority={priority}
        />
      </Link>
      <CardContent className="flex flex-1 flex-col justify-between gap-2 p-3.5">
        {/* min-h-6 và py-1: mỗi liên kết cao ít nhất 24px để chạm không nhầm (WCAG 2.5.8). */}
        <div>
          <Link
            href={`/products/${product.slug}`}
            className="line-clamp-2 min-h-6 text-sm font-medium leading-snug text-foreground hover:text-primary"
          >
            {product.name}
          </Link>
          <Link
            href={`/stores/${product.store.slug}`}
            className="block truncate py-1 text-xs text-muted-foreground hover:underline"
          >
            {product.store.name}
          </Link>
        </div>

        <div className="space-y-1 pt-1">
          <p className="text-base font-bold text-primary">
            {formatVnd(product.minPrice)}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Star className="size-3.5 fill-amber-400 text-amber-400" />
              {product.ratingCount > 0
                ? `${product.ratingAvg.toFixed(1)} (${product.ratingCount})`
                : "Chưa có đánh giá"}
            </span>
            <span className="whitespace-nowrap">Đã bán {formatNumber(product.soldCount)}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
