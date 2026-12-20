"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { MobileActionBar } from "@/components/shop/mobile-action-bar";
import { SafeImage } from "@/components/shop/safe-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Cart, CartItem } from "@/types/shop";

export default function CartPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { status, isAuthenticated } = useAuth();

  const [rawSelectedIds, setRawSelectedIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login?redirect=/cart");
    }
  }, [status, router]);

  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: ({ signal }) => api.get<Cart>("/cart", { signal }),
    enabled: isAuthenticated,
  });

  const allItems = useMemo(
    () => cartQuery.data?.groups.flatMap((g) => g.items) ?? [],
    [cartQuery.data],
  );

  const availableItemIds = useMemo(
    () => allItems.filter((item) => item.available).map((item) => item.id),
    [allItems],
  );

  const selectedIds = useMemo(() => {
    const validSet = new Set(availableItemIds);
    return rawSelectedIds.filter((id) => validSet.has(id));
  }, [availableItemIds, rawSelectedIds]);

  const setSelectedIds = setRawSelectedIds;

  const updateQtyMutation = useMutation({
    mutationFn: ({ id, quantity }: { id: string; quantity: number }) =>
      api.patch<Cart>(`/cart/items/${id}`, { quantity }),
    onSuccess: (updated) => {
      setErrorMsg(null);
      queryClient.setQueryData(["cart"], updated);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Không thể cập nhật số lượng sản phẩm",
      );
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: (id: string) => api.delete<Cart>(`/cart/items/${id}`),
    onSuccess: (updated) => {
      setErrorMsg(null);
      queryClient.setQueryData(["cart"], updated);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không thể xóa sản phẩm",
      );
    },
  });

  const clearCartMutation = useMutation({
    mutationFn: () => api.delete("/cart"),
    onSuccess: () => {
      setErrorMsg(null);
      setSelectedIds([]);
      queryClient.setQueryData<Cart>(["cart"], {
        itemCount: 0,
        subtotal: 0,
        groups: [],
      });
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không thể xóa giỏ hàng",
      );
    },
  });

  if (status === "loading" || (isAuthenticated && cartQuery.isLoading)) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  if (cartQuery.isError) {
    return (
      <Card data-testid="cart-error-state">
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-destructive">
            {cartQuery.error instanceof ApiError
              ? cartQuery.error.message
              : "Không thể tải giỏ hàng lúc này."}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void cartQuery.refetch()}
          >
            Thử lại
          </Button>
        </CardContent>
      </Card>
    );
  }

  const cart = cartQuery.data;
  const groups = cart?.groups ?? [];

  if (groups.length === 0) {
    return (
      <Card data-testid="cart-empty-state">
        <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
          <ShoppingBag className="size-12 text-muted-foreground/40" />
          <div className="space-y-1">
            <h1 className="text-xl font-semibold">
              Giỏ hàng của bạn đang trống
            </h1>
            <p className="text-sm text-muted-foreground">
              Hãy thêm sản phẩm yêu thích từ các cửa hàng để bắt đầu mua sắm.
            </p>
          </div>
          <Button asChild>
            <Link href="/products">Khám phá sản phẩm</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const selectedSet = new Set(selectedIds);
  const allAvailableSelected =
    availableItemIds.length > 0 &&
    availableItemIds.every((id) => selectedSet.has(id));

  const selectedItems: CartItem[] = allItems.filter(
    (item) => item.available && selectedSet.has(item.id),
  );
  const selectedSubtotal = selectedItems.reduce(
    (sum, item) => sum + item.lineTotal,
    0,
  );
  const selectedTotalQty = selectedItems.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  function toggleAll(checked: boolean) {
    setSelectedIds(checked ? [...availableItemIds] : []);
  }

  function toggleStore(storeItems: CartItem[], checked: boolean) {
    const storeAvailableIds = storeItems
      .filter((i) => i.available)
      .map((i) => i.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of storeAvailableIds) {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      }
      return Array.from(next);
    });
  }

  function toggleItem(itemId: string, checked: boolean) {
    setSelectedIds((prev) => {
      if (checked) {
        return prev.includes(itemId) ? prev : [...prev, itemId];
      }
      return prev.filter((id) => id !== itemId);
    });
  }

  function handleCheckout() {
    if (selectedIds.length === 0) return;
    router.push(`/checkout?items=${encodeURIComponent(selectedIds.join(","))}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Giỏ hàng</h1>
          <p className="text-sm text-muted-foreground">
            Chọn sản phẩm từ một hoặc nhiều cửa hàng để thanh toán cùng lúc.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={clearCartMutation.isPending}
          onClick={() => clearCartMutation.mutate()}
          data-testid="cart-clear-all-button"
        >
          <Trash2 className="size-4" />
          Xóa toàn bộ giỏ
        </Button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {errorMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card size="sm">
            <CardContent className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={allAvailableSelected}
                  disabled={availableItemIds.length === 0}
                  onChange={(e) => toggleAll(e.target.checked)}
                  className="size-4 rounded border-input accent-primary"
                  data-testid="cart-select-all"
                />
                <span>
                  Chọn tất cả ({availableItemIds.length} sản phẩm khả dụng)
                </span>
              </label>
            </CardContent>
          </Card>

          {groups.map((group) => {
            const storeAvailable = group.items.filter((i) => i.available);
            const storeChecked =
              storeAvailable.length > 0 &&
              storeAvailable.every((i) => selectedSet.has(i.id));

            return (
              <Card
                key={group.store.id}
                data-testid={`cart-store-group-${group.store.slug}`}
              >
                <CardHeader className="border-b pb-3">
                  <div className="flex items-center gap-2.5">
                    {/* Nhãn có padding để vùng chạm đủ lớn trên mobile. */}
                    <label className="-m-2.5 flex shrink-0 cursor-pointer p-2.5">
                      <input
                        type="checkbox"
                        checked={storeChecked}
                        disabled={storeAvailable.length === 0}
                        onChange={(e) =>
                          toggleStore(group.items, e.target.checked)
                        }
                        aria-label={`Chọn mọi sản phẩm của ${group.store.name}`}
                        className="size-4 rounded border-input accent-primary"
                        data-testid={`cart-store-checkbox-${group.store.slug}`}
                      />
                    </label>
                    <Store className="size-4 text-muted-foreground" />
                    <Link
                      href={`/stores/${group.store.slug}`}
                      className="text-sm font-semibold hover:text-primary hover:underline"
                    >
                      {group.store.name}
                    </Link>
                  </div>
                </CardHeader>

                <CardContent className="divide-y p-0">
                  {group.items.map((item) => {
                    const overStock =
                      item.available && item.quantity > item.stock;
                    return (
                      <div
                        key={item.id}
                        data-testid={`cart-item-${item.id}`}
                        className={cn(
                          "flex flex-col gap-4 p-4 sm:flex-row sm:items-center",
                          !item.available && "bg-muted/30 opacity-75",
                        )}
                      >
                        <div className="flex items-start gap-3 sm:flex-1">
                          <label className="-m-2.5 flex shrink-0 cursor-pointer p-2.5">
                            <input
                              type="checkbox"
                              checked={selectedSet.has(item.id)}
                              disabled={!item.available}
                              onChange={(e) =>
                                toggleItem(item.id, e.target.checked)
                              }
                              aria-label={`Chọn ${item.productName}, ${item.variantName}`}
                              className="mt-1 size-4 rounded border-input accent-primary"
                              data-testid={`cart-item-checkbox-${item.id}`}
                            />
                          </label>
                          <Link
                            href={`/products/${item.productSlug}`}
                            className="relative size-20 shrink-0 overflow-hidden rounded-lg border bg-muted"
                          >
                            <SafeImage
                              src={item.imageUrl}
                              alt={item.productName}
                            />
                          </Link>
                          <div className="min-w-0 flex-1 space-y-1">
                            <Link
                              href={`/products/${item.productSlug}`}
                              className="line-clamp-2 text-sm font-medium hover:text-primary"
                            >
                              {item.productName}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              Phân loại: {item.variantName}
                            </p>
                            <p className="text-sm font-semibold text-primary">
                              {formatVnd(item.unitPrice)}
                            </p>
                            {!item.available ? (
                              <Badge
                                variant="destructive"
                                className="mt-1"
                              >
                                Hết hàng / Ngừng bán
                              </Badge>
                            ) : overStock ? (
                              <p className="flex items-center gap-1 text-xs text-amber-700">
                                <AlertTriangle className="size-3.5 shrink-0" />
                                Chỉ còn {item.stock} sản phẩm trong kho
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-4 sm:justify-end">
                          <div className="inline-flex items-center rounded-lg border bg-background">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={
                                !item.available ||
                                item.quantity <= 1 ||
                                updateQtyMutation.isPending
                              }
                              onClick={() =>
                                updateQtyMutation.mutate({
                                  id: item.id,
                                  // Kho còn ít hơn số trong giỏ thì về thẳng số còn lại:
                                  // giảm từng chiếc sẽ bị backend từ chối.
                                  quantity: Math.min(
                                    item.quantity - 1,
                                    item.stock,
                                  ),
                                })
                              }
                              aria-label="Giảm số lượng"
                              data-testid={`cart-item-dec-${item.id}`}
                            >
                              <Minus className="size-3.5" />
                            </Button>
                            <span
                              className="w-10 text-center text-sm font-medium"
                              data-testid={`cart-item-qty-${item.id}`}
                            >
                              {item.quantity}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={
                                !item.available ||
                                item.quantity >= item.stock ||
                                updateQtyMutation.isPending
                              }
                              onClick={() =>
                                updateQtyMutation.mutate({
                                  id: item.id,
                                  quantity: item.quantity + 1,
                                })
                              }
                              aria-label="Tăng số lượng"
                              data-testid={`cart-item-inc-${item.id}`}
                            >
                              <Plus className="size-3.5" />
                            </Button>
                          </div>

                          <div className="min-w-[96px] text-right">
                            <p className="text-sm font-bold">
                              {formatVnd(item.lineTotal)}
                            </p>
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={removeItemMutation.isPending}
                            onClick={() => removeItemMutation.mutate(item.id)}
                            aria-label="Xóa sản phẩm"
                            className="text-muted-foreground hover:text-destructive"
                            data-testid={`cart-item-remove-${item.id}`}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle>Tóm tắt đơn hàng</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Sản phẩm đã chọn</span>
                  <span>
                    {selectedItems.length} dòng ({selectedTotalQty} SP)
                  </span>
                </div>
                <div className="flex justify-between font-medium">
                  <span>Tạm tính</span>
                  <span
                    className="text-base font-bold text-primary"
                    data-testid="cart-selected-subtotal"
                  >
                    {formatVnd(selectedSubtotal)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Phí vận chuyển theo từng cửa hàng sẽ được tính tại trang
                  thanh toán.
                </p>
              </div>

              <Button
                type="button"
                size="lg"
                className="hidden w-full lg:inline-flex"
                disabled={selectedIds.length === 0}
                onClick={handleCheckout}
                data-testid="cart-checkout-button"
              >
                Tiến hành đặt hàng
              </Button>
              {selectedIds.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground">
                  Vui lòng tick chọn ít nhất 1 sản phẩm khả dụng.
                </p>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </div>

      <MobileActionBar className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            Tạm tính ({selectedTotalQty} sản phẩm)
          </p>
          <p className="truncate text-lg font-bold text-primary">
            {formatVnd(selectedSubtotal)}
          </p>
        </div>
        <Button
          type="button"
          size="lg"
          className="h-11 px-5"
          disabled={selectedIds.length === 0}
          onClick={handleCheckout}
          data-testid="cart-mobile-checkout-button"
        >
          Đặt hàng
        </Button>
      </MobileActionBar>
    </div>
  );
}
