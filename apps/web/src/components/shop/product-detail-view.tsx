"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Minus,
  Plus,
  ShoppingCart,
  Star,
  Store,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StartChatButton } from "@/components/chat/start-chat-button";
import { FollowStoreButton } from "@/components/shop/follow-store-button";
import { MobileActionBar } from "@/components/shop/mobile-action-bar";
import { SafeImage } from "@/components/shop/safe-image";
import { UserAvatar } from "@/components/user/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatNumber, formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  Cart,
  ProductDetail,
  ReviewItem,
  ReviewSummary,
} from "@/types/shop";

interface ProductDetailViewProps {
  product: ProductDetail;
}

export function ProductDetailView({ product }: ProductDetailViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAuthenticated, status: authStatus } = useAuth();
  // Sau khi tải lại trang, phiên đăng nhập cần một lần refresh token mới biết
  // người dùng là ai. Bấm mua trong lúc đó sẽ bị coi là chưa đăng nhập và bị
  // đẩy sang /login, nên tạm khóa hai nút mua cho đến khi biết trạng thái.
  const authLoading = authStatus === "loading";

  const images =
    product.images.length > 0
      ? [...product.images].sort((a, b) => a.sortOrder - b.sortOrder)
      : product.thumbnailUrl
        ? [{ id: "thumb", url: product.thumbnailUrl, sortOrder: 0 }]
        : [];

  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(
    images[0]?.url ?? null,
  );

  const initialVariant =
    product.variants.find((v) => v.stock > 0) ?? product.variants[0] ?? null;
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    initialVariant?.id ?? null,
  );
  const [quantity, setQuantity] = useState(1);
  const [actionMessage, setActionMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [reviewRatingFilter, setReviewRatingFilter] = useState<number | null>(
    null,
  );
  const [reviewPage, setReviewPage] = useState(1);

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ??
    initialVariant;

  const reviewsQuery = useQuery({
    queryKey: [
      "products",
      product.id,
      "reviews",
      { rating: reviewRatingFilter, page: reviewPage },
    ],
    queryFn: ({ signal }) =>
      api.getPage<ReviewItem>(`/products/${product.id}/reviews`, {
        query: {
          rating: reviewRatingFilter ?? undefined,
          page: reviewPage,
          limit: 10,
        },
        signal,
      }),
  });

  const addToCartMutation = useMutation({
    mutationFn: (input: { variantId: string; quantity: number }) =>
      api.post<Cart>("/cart/items", input),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(["cart"], updatedCart);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });

  function handleSelectVariant(variantId: string) {
    setSelectedVariantId(variantId);
    setQuantity(1);
    setActionMessage(null);
  }

  async function handleAddToCart(buyNow = false) {
    setActionMessage(null);

    if (!selectedVariant) {
      setActionMessage({
        type: "error",
        text: "Sản phẩm hiện chưa có phân loại khả dụng",
      });
      return;
    }

    if (authLoading) {
      return;
    }

    if (!isAuthenticated) {
      router.push(
        `/login?redirect=${encodeURIComponent(`/products/${product.slug}`)}`,
      );
      return;
    }

    try {
      const updatedCart = await addToCartMutation.mutateAsync({
        variantId: selectedVariant.id,
        quantity,
      });

      if (buyNow) {
        const matchedItem = updatedCart.groups
          .flatMap((g) => g.items)
          .find((item) => item.variantId === selectedVariant.id);

        if (matchedItem) {
          router.push(`/checkout?items=${encodeURIComponent(matchedItem.id)}`);
          return;
        }
        router.push("/cart");
        return;
      }

      setActionMessage({
        type: "success",
        text: "Đã thêm sản phẩm vào giỏ hàng",
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setActionMessage({ type: "error", text: err.message });
      } else {
        setActionMessage({
          type: "error",
          text: "Không thể thêm vào giỏ hàng, vui lòng thử lại",
        });
      }
    }
  }

  const maxStock = selectedVariant?.stock ?? 0;
  const isOutOfStock = !selectedVariant || maxStock <= 0;

  const reviewSummary = reviewsQuery.data?.meta?.summary as
    | ReviewSummary
    | undefined;
  const reviews = reviewsQuery.data?.data ?? [];
  const reviewMeta = reviewsQuery.data?.meta;

  // Nút mua xuất hiện ở hai chỗ: trong trang (desktop) và ở thanh dưới màn hình (mobile).
  const purchaseButtonProps = {
    type: "button",
    size: "lg",
    disabled: isOutOfStock || addToCartMutation.isPending || authLoading,
  } as const;

  const cartFeedback = actionMessage ? (
    <div
      role="status"
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm",
        actionMessage.type === "success"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      <span className="flex items-center gap-1.5">
        {actionMessage.type === "success" ? (
          <Check className="size-4 shrink-0" />
        ) : null}
        {actionMessage.text}
      </span>
      {actionMessage.type === "success" ? (
        <Link href="/cart" className="shrink-0 font-semibold underline">
          Xem giỏ hàng
        </Link>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="space-y-8">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
      >
        <Link href="/" className="hover:text-foreground">
          Trang chủ
        </Link>
        <ChevronRight className="size-3.5" />
        <Link href="/products" className="hover:text-foreground">
          Sản phẩm
        </Link>
        <ChevronRight className="size-3.5" />
        <Link
          href={`/products?categorySlug=${encodeURIComponent(product.category.slug)}`}
          className="hover:text-foreground"
        >
          {product.category.name}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="truncate font-medium text-foreground">
          {product.name}
        </span>
      </nav>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          <div className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
            <SafeImage
              key={selectedImageUrl ?? "none"}
              src={selectedImageUrl}
              alt={product.name}
              className="object-contain"
              sizes="(min-width: 1280px) 608px, (min-width: 768px) 50vw, 100vw"
              priority
            />
          </div>
          {images.length > 1 ? (
            <div className="flex gap-2 overflow-x-auto p-0.5 pb-1">
              {images.map((img, index) => (
                <button
                  key={img.id}
                  type="button"
                  aria-label={`Xem ảnh ${index + 1} trên ${images.length}`}
                  aria-pressed={selectedImageUrl === img.url}
                  onClick={() => setSelectedImageUrl(img.url)}
                  className={cn(
                    "relative size-16 shrink-0 overflow-hidden rounded-lg border bg-muted transition-all",
                    selectedImageUrl === img.url
                      ? "ring-2 ring-primary"
                      : "opacity-75 hover:opacity-100",
                  )}
                >
                  <SafeImage src={img.url} alt="" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="space-y-5">
          <div className="space-y-2">
            <h1
              className="text-2xl font-bold tracking-tight md:text-3xl"
              data-testid="product-detail-title"
            >
              {product.name}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Star className="size-4 fill-amber-400 text-amber-400" />
                <strong className="text-foreground">
                  {product.ratingCount > 0
                    ? product.ratingAvg.toFixed(1)
                    : "Chưa có"}
                </strong>
                <span>({product.ratingCount} đánh giá)</span>
              </span>
              <span>•</span>
              <span>Đã bán {formatNumber(product.soldCount)}</span>
            </div>
          </div>

          <div className="rounded-xl bg-muted/60 px-4 py-3">
            <p
              className="text-2xl font-bold text-primary md:text-3xl"
              data-testid="product-detail-price"
            >
              {formatVnd(selectedVariant?.price ?? product.minPrice)}
            </p>
            {selectedVariant ? (
              <p className="mt-1 text-xs text-muted-foreground">
                SKU: {selectedVariant.sku} ·{" "}
                {selectedVariant.stock > 0
                  ? `Còn ${formatNumber(selectedVariant.stock)} sản phẩm`
                  : "Hết hàng"}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Phân loại</p>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((variant) => {
                const selected = selectedVariant?.id === variant.id;
                const disabled = variant.stock <= 0;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectVariant(variant.id)}
                    data-testid={`variant-chip-${variant.id}`}
                    data-variant-name={variant.name}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "bg-background hover:bg-muted",
                      disabled &&
                        "cursor-not-allowed opacity-50 line-through",
                    )}
                  >
                    {variant.name}
                    {disabled ? " (Hết hàng)" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Số lượng</p>
            <div className="inline-flex items-center rounded-lg border bg-background">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={isOutOfStock || quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Giảm số lượng"
                data-testid="product-qty-decrease"
              >
                <Minus className="size-3.5" />
              </Button>
              <input
                type="number"
                aria-label="Số lượng"
                min={1}
                max={Math.max(1, maxStock)}
                value={quantity}
                disabled={isOutOfStock}
                onChange={(e) => {
                  const val = Math.floor(Number(e.target.value));
                  if (!Number.isNaN(val)) {
                    setQuantity(
                      Math.min(Math.max(1, val), Math.max(1, maxStock)),
                    );
                  }
                }}
                className="h-8 w-14 border-x bg-transparent text-center text-sm outline-none pointer-coarse:h-9"
                data-testid="product-qty-input"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={isOutOfStock || quantity >= maxStock}
                onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
                aria-label="Tăng số lượng"
                data-testid="product-qty-increase"
              >
                <Plus className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="hidden space-y-3 lg:block">
            {cartFeedback ? (
              <div data-testid="product-cart-feedback">{cartFeedback}</div>
            ) : null}
            <div className="flex flex-wrap gap-3 pt-1">
              <Button
                {...purchaseButtonProps}
                variant="outline"
                onClick={() => void handleAddToCart(false)}
                data-testid="add-to-cart-button"
              >
                <ShoppingCart className="size-4" />
                Thêm vào giỏ hàng
              </Button>
              <Button
                {...purchaseButtonProps}
                onClick={() => void handleAddToCart(true)}
                data-testid="buy-now-button"
              >
                <Zap className="size-4" />
                Mua ngay
              </Button>
            </div>
          </div>

          <Card size="sm">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Store className="size-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{product.store.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Cửa hàng đã được xác minh
                    </p>
                  </div>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={`/stores/${product.store.slug}`}
                    data-testid="visit-store-link"
                  >
                    Xem cửa hàng
                  </Link>
                </Button>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <FollowStoreButton storeSlug={product.store.slug} />
                <StartChatButton
                  storeId={product.store.id}
                  storeSlug={product.store.slug}
                  productSlug={product.slug}
                  label="Hỏi shop về sản phẩm"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Mô tả sản phẩm</CardTitle>
        </CardHeader>
        <CardContent>
          {product.description ? (
            <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {product.description}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Người bán chưa cập nhật mô tả cho sản phẩm này.
            </p>
          )}
        </CardContent>
      </Card>

      <Card id="reviews">
        <CardHeader>
          <CardTitle>Đánh giá sản phẩm</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {reviewSummary ? (
            <div className="grid gap-6 rounded-xl bg-muted/40 p-4 md:grid-cols-[200px_1fr]">
              <div className="flex flex-col items-center justify-center border-b pb-4 md:border-r md:border-b-0 md:pr-6 md:pb-0">
                <span className="text-4xl font-bold">
                  {reviewSummary.ratingCount > 0
                    ? reviewSummary.ratingAvg.toFixed(1)
                    : "0.0"}
                </span>
                <div className="my-1 flex items-center gap-0.5">
                  {Array.from({ length: 5 }, (_, idx) => (
                    <Star
                      key={idx}
                      className={cn(
                        "size-4",
                        idx < Math.round(reviewSummary.ratingAvg)
                          ? "fill-amber-400 text-amber-400"
                          : "text-muted-foreground/30",
                      )}
                    />
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">
                  {reviewSummary.ratingCount} đánh giá
                </span>
              </div>

              <div className="space-y-1.5">
                {([5, 4, 3, 2, 1] as const).map((star) => {
                  const count = reviewSummary.distribution[star] ?? 0;
                  const pct =
                    reviewSummary.ratingCount > 0
                      ? Math.round((count / reviewSummary.ratingCount) * 100)
                      : 0;
                  return (
                    <div
                      key={star}
                      className="flex items-center gap-2 text-xs"
                    >
                      <span className="w-10 shrink-0 font-medium">
                        {star} sao
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-amber-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-right text-muted-foreground">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Badge
              asChild
              variant={reviewRatingFilter === null ? "default" : "outline"}
              className="h-6 cursor-pointer px-3 py-1"
            >
              <button
                type="button"
                aria-pressed={reviewRatingFilter === null}
                onClick={() => {
                  setReviewRatingFilter(null);
                  setReviewPage(1);
                }}
              >
                Tất cả
              </button>
            </Badge>
            {[5, 4, 3, 2, 1].map((star) => (
              <Badge
                key={star}
                asChild
                variant={reviewRatingFilter === star ? "default" : "outline"}
                className="h-6 cursor-pointer px-3 py-1"
              >
                <button
                  type="button"
                  aria-pressed={reviewRatingFilter === star}
                  onClick={() => {
                    setReviewRatingFilter(star);
                    setReviewPage(1);
                  }}
                >
                  {star} sao
                </button>
              </Badge>
            ))}
          </div>

          {reviewsQuery.isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }, (_, i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse rounded-lg bg-muted"
                />
              ))}
            </div>
          ) : reviews.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Chưa có đánh giá nào phù hợp.
            </p>
          ) : (
            <div className="divide-y" data-testid="product-reviews-list">
              {reviews.map((review) => (
                <div key={review.id} className="space-y-2 py-4 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar
                        src={review.user.avatarUrl}
                        name={review.user.fullName}
                        size={32}
                      />
                      <div>
                        <p className="text-sm font-medium">
                          {review.user.fullName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Phân loại: {review.variantName} ·{" "}
                          {formatDate(review.createdAt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5">
                      {Array.from({ length: 5 }, (_, idx) => (
                        <Star
                          key={idx}
                          className={cn(
                            "size-3.5",
                            idx < review.rating
                              ? "fill-amber-400 text-amber-400"
                              : "text-muted-foreground/30",
                          )}
                        />
                      ))}
                    </div>
                  </div>
                  {review.comment ? (
                    <p className="text-sm text-foreground">{review.comment}</p>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {reviewMeta && reviewMeta.totalPages > 1 ? (
            <div className="flex items-center justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={reviewPage <= 1}
                onClick={() => setReviewPage((p) => Math.max(1, p - 1))}
              >
                Trước
              </Button>
              <span className="text-xs text-muted-foreground">
                Trang {reviewMeta.page} / {reviewMeta.totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={reviewPage >= reviewMeta.totalPages}
                onClick={() => setReviewPage((p) => p + 1)}
              >
                Sau
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <MobileActionBar className="space-y-2.5">
        {cartFeedback}
        {/* Thanh hiện từ đầu trang, nên ghi rõ phân loại và giá sắp mua. */}
        {selectedVariant ? (
          <p className="flex items-center justify-between gap-3 text-sm">
            <span className="truncate text-muted-foreground">
              {selectedVariant.name} · SL: {quantity}
            </span>
            <span className="shrink-0 font-bold text-primary">
              {formatVnd(selectedVariant.price)}
            </span>
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button
            {...purchaseButtonProps}
            variant="outline"
            className="h-11 flex-1 px-2"
            onClick={() => void handleAddToCart(false)}
            data-testid="product-mobile-add-to-cart-button"
          >
            <ShoppingCart className="size-4" />
            Thêm vào giỏ
          </Button>
          <Button
            {...purchaseButtonProps}
            className="h-11 flex-1 px-2"
            onClick={() => void handleAddToCart(true)}
            data-testid="product-mobile-buy-now-button"
          >
            <Zap className="size-4" />
            Mua ngay
          </Button>
        </div>
      </MobileActionBar>
    </div>
  );
}
