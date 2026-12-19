"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CreditCard,
  MapPin,
  Plus,
  Store,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { MobileActionBar } from "@/components/shop/mobile-action-bar";
import { SafeImage } from "@/components/shop/safe-image";
import { VoucherPicker } from "@/components/shop/voucher-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  Address,
  CreateOrderResult,
  OrderPreview,
  PaymentMethod,
} from "@/types/shop";
import type { AvailableVoucher } from "@/types/voucher";

/** Chỗ áp mã: mã của sàn, hoặc mã của một cửa hàng (theo storeId). */
type VoucherSlot = { kind: "platform" } | { kind: "shop"; storeId: string };

const slotKey = (slot: VoucherSlot) =>
  slot.kind === "platform" ? "platform" : slot.storeId;

/** Các mã đang áp, đọc từ kết quả preview của backend. */
function appliedCodes(preview: OrderPreview): string[] {
  return [
    preview.platformVoucher?.code,
    ...preview.groups.map((g) => g.shopVoucher?.code),
  ].filter((code): code is string => Boolean(code));
}

/**
 * Danh sách mã sau khi áp `code` vào `slot`: mã cũ ở cùng chỗ bị thay. Nếu mã có trong
 * danh sách mã đang có thì lấy đúng chỗ của nó (khách có thể gõ mã của shop ở ô của sàn).
 */
function codesAfterApply(
  preview: OrderPreview,
  code: string,
  slot: VoucherSlot,
  available: AvailableVoucher[],
): string[] {
  const known = available.find((v) => v.code === code);
  const target: VoucherSlot = known
    ? known.scope === "PLATFORM"
      ? { kind: "platform" }
      : { kind: "shop", storeId: known.storeId ?? "" }
    : slot;
  const keep: string[] = [];
  if (target.kind !== "platform" && preview.platformVoucher) {
    keep.push(preview.platformVoucher.code);
  }
  for (const group of preview.groups) {
    const isTarget = target.kind === "shop" && target.storeId === group.store.id;
    if (group.shopVoucher && !isTarget) {
      keep.push(group.shopVoucher.code);
    }
  }
  return [...new Set([...keep.filter((c) => c !== code), code])];
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { status, isAuthenticated } = useAuth();

  const rawItems = searchParams.get("items") ?? "";
  const cartItemIds = useMemo(
    () =>
      Array.from(
        new Set(
          rawItems
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ),
    [rawItems],
  );

  const [selectedAddressOverride, setSelectedAddressId] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("COD");
  const [note, setNote] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [orderSubmitted, setOrderSubmitted] = useState(false);
  const [voucherCodes, setVoucherCodes] = useState<string[]>([]);
  const [voucherErrors, setVoucherErrors] = useState<Record<string, string>>(
    {},
  );

  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addrForm, setAddrForm] = useState({
    recipientName: "",
    phone: "",
    province: "",
    district: "",
    ward: "",
    street: "",
    isDefault: true,
  });
  const [addrError, setAddrError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") {
      const target = rawItems
        ? `/checkout?items=${encodeURIComponent(rawItems)}`
        : "/checkout";
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
    }
  }, [status, rawItems, router]);

  const addressesQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: ({ signal }) =>
      api.get<Address[]>("/users/me/addresses", { signal }),
    enabled: isAuthenticated,
  });

  const selectedAddressId = useMemo(() => {
    const list = addressesQuery.data ?? [];
    if (list.length === 0) return "";
    if (
      selectedAddressOverride &&
      list.some((a) => a.id === selectedAddressOverride)
    ) {
      return selectedAddressOverride;
    }
    return (list.find((a) => a.isDefault) ?? list[0]).id;
  }, [addressesQuery.data, selectedAddressOverride]);

  const previewQuery = useQuery({
    queryKey: ["order-preview", cartItemIds, voucherCodes],
    queryFn: ({ signal }) =>
      api.post<OrderPreview>(
        "/orders/preview",
        { cartItemIds, voucherCodes },
        { signal },
      ),
    enabled: isAuthenticated && cartItemIds.length > 0 && !orderSubmitted,
    retry: false,
  });

  const storeIds = useMemo(
    () => (previewQuery.data?.groups ?? []).map((g) => g.store.id),
    [previewQuery.data],
  );
  const vouchersQuery = useQuery({
    queryKey: ["vouchers-available", storeIds],
    queryFn: ({ signal }) =>
      api.get<AvailableVoucher[]>("/vouchers/available", {
        query: { storeIds: storeIds.join(",") },
        signal,
      }),
    enabled: isAuthenticated && storeIds.length > 0 && !orderSubmitted,
  });
  const availableVouchers = vouchersQuery.data ?? [];

  // Áp hoặc bỏ mã: tính lại preview với danh sách mã mới, chỉ đổi khi backend chấp nhận.
  const voucherMutation = useMutation({
    mutationFn: async ({ codes }: { codes: string[]; slot: VoucherSlot }) =>
      api.post<OrderPreview>("/orders/preview", {
        cartItemIds,
        voucherCodes: codes,
      }),
    onSuccess: (preview, { slot }) => {
      const codes = appliedCodes(preview);
      queryClient.setQueryData(["order-preview", cartItemIds, codes], preview);
      setVoucherCodes(codes);
      setVoucherErrors((prev) => {
        const next = { ...prev };
        delete next[slotKey(slot)];
        return next;
      });
    },
    onError: (err, { slot }) => {
      setVoucherErrors((prev) => ({
        ...prev,
        [slotKey(slot)]:
          err instanceof ApiError ? err.message : "Không thể áp mã giảm giá",
      }));
    },
  });

  function applyVoucher(code: string, slot: VoucherSlot) {
    const preview = previewQuery.data;
    if (!preview) return;
    voucherMutation.mutate({
      codes: codesAfterApply(preview, code, slot, availableVouchers),
      slot,
    });
  }

  function removeVoucher(code: string, slot: VoucherSlot) {
    voucherMutation.mutate({
      codes: voucherCodes.filter((c) => c !== code),
      slot,
    });
  }

  const createAddressMutation = useMutation({
    mutationFn: (payload: typeof addrForm) =>
      api.post<Address>("/users/me/addresses", payload),
    onSuccess: (created) => {
      setAddrError(null);
      setShowAddAddress(false);
      setAddrForm({
        recipientName: "",
        phone: "",
        province: "",
        district: "",
        ward: "",
        street: "",
        isDefault: false,
      });
      queryClient.setQueryData<Address[]>(["addresses"], (prev) => [
        ...(prev ?? []),
        created,
      ]);
      setSelectedAddressId(created.id);
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (err) => {
      setAddrError(
        err instanceof ApiError ? err.message : "Không thể thêm địa chỉ",
      );
    },
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      api.post<CreateOrderResult>("/orders", {
        cartItemIds,
        addressId: selectedAddressId,
        paymentMethod,
        note: note.trim() || undefined,
        voucherCodes,
      }),
    onSuccess: (result) => {
      setOrderSubmitted(true);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });

      if (result.paymentUrl) {
        window.location.href = result.paymentUrl;
        return;
      }
      router.replace(`/orders/${result.order.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Không thể tạo đơn hàng, vui lòng thử lại");
      }
    },
  });

  function handleAddAddressSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddrError(null);

    if (addrForm.recipientName.trim().length < 2) {
      setAddrError("Tên người nhận phải dài ít nhất 2 ký tự");
      return;
    }
    if (!/^0\d{9}$/.test(addrForm.phone.trim())) {
      setAddrError("Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0");
      return;
    }
    if (
      !addrForm.province.trim() ||
      !addrForm.district.trim() ||
      !addrForm.ward.trim() ||
      !addrForm.street.trim()
    ) {
      setAddrError("Vui lòng nhập đầy đủ địa chỉ giao hàng");
      return;
    }

    createAddressMutation.mutate({
      recipientName: addrForm.recipientName.trim(),
      phone: addrForm.phone.trim(),
      province: addrForm.province.trim(),
      district: addrForm.district.trim(),
      ward: addrForm.ward.trim(),
      street: addrForm.street.trim(),
      isDefault: addrForm.isDefault,
    });
  }

  function handlePlaceOrder() {
    setSubmitError(null);
    if (!selectedAddressId) {
      setSubmitError("Vui lòng chọn hoặc thêm địa chỉ giao hàng");
      return;
    }
    createOrderMutation.mutate();
  }

  if (status === "loading") {
    return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  }

  if (!isAuthenticated) {
    return null;
  }

  if (cartItemIds.length === 0) {
    return (
      <Card>
        <CardContent className="space-y-3 py-12 text-center">
          <p className="font-medium">Chưa có sản phẩm nào được chọn để đặt hàng</p>
          <Button asChild>
            <Link href="/cart">Quay lại giỏ hàng</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (previewQuery.isLoading || addressesQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="h-72 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (previewQuery.isError) {
    // Mã vừa hết hạn hoặc hết lượt: cho khách bỏ mã và tính lại thay vì kẹt ở trang lỗi.
    const voucherFailed =
      voucherCodes.length > 0 &&
      previewQuery.error instanceof ApiError &&
      previewQuery.error.code.startsWith("VOUCHER_");
    return (
      <Card>
        <CardContent className="space-y-4 py-12 text-center">
          <p className="text-sm font-medium text-destructive">
            {previewQuery.error instanceof ApiError
              ? previewQuery.error.message
              : "Không thể tính toán đơn hàng"}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {voucherFailed ? (
              <Button type="button" onClick={() => setVoucherCodes([])}>
                Bỏ mã giảm giá và tính lại
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/cart">Quay lại giỏ hàng</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const preview = previewQuery.data;
  const addresses = addressesQuery.data ?? [];

  if (!preview) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Thanh toán</h1>
        <p className="text-sm text-muted-foreground">
          Kiểm tra địa chỉ nhận hàng, phương thức thanh toán và chi phí từng cửa hàng.
        </p>
      </div>

      {submitError ? (
        <div
          role="alert"
          data-testid="checkout-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{submitError}</span>
          <Link href="/cart" className="font-semibold underline">
            Về giỏ hàng
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <MapPin className="size-4 text-primary" />
                Địa chỉ giao hàng
              </CardTitle>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAddAddress((prev) => !prev)}
                data-testid="checkout-add-address-toggle"
              >
                <Plus className="size-4" />
                Thêm địa chỉ
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {addresses.length === 0 && !showAddAddress ? (
                <p className="text-sm text-muted-foreground">
                  Bạn chưa có địa chỉ giao hàng nào. Hãy thêm địa chỉ mới.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {addresses.map((addr) => (
                    <label
                      key={addr.id}
                      data-testid={`checkout-address-${addr.id}`}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                        selectedAddressId === addr.id
                          ? "border-primary bg-primary/5"
                          : "hover:bg-muted/40",
                      )}
                    >
                      <input
                        type="radio"
                        name="addressId"
                        value={addr.id}
                        checked={selectedAddressId === addr.id}
                        onChange={() => setSelectedAddressId(addr.id)}
                        className="mt-1 size-4 accent-primary"
                      />
                      <div className="flex-1 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">
                            {addr.recipientName}
                          </span>
                          <span className="text-muted-foreground">
                            · {addr.phone}
                          </span>
                          {addr.isDefault ? (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                              Mặc định
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-muted-foreground">
                          {addr.street}, {addr.ward}, {addr.district},{" "}
                          {addr.province}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {showAddAddress ? (
                <form
                  onSubmit={handleAddAddressSubmit}
                  className="space-y-3 rounded-xl border bg-muted/30 p-4"
                  data-testid="checkout-add-address-form"
                >
                  <p className="text-sm font-semibold">Địa chỉ mới</p>
                  {addrError ? (
                    <p className="text-xs text-destructive">{addrError}</p>
                  ) : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      placeholder="Họ tên người nhận"
                      value={addrForm.recipientName}
                      onChange={(e) =>
                        setAddrForm((p) => ({
                          ...p,
                          recipientName: e.target.value,
                        }))
                      }
                      required
                    />
                    <Input
                      placeholder="Số điện thoại (10 số, vd: 0901234567)"
                      value={addrForm.phone}
                      onChange={(e) =>
                        setAddrForm((p) => ({ ...p, phone: e.target.value }))
                      }
                      required
                    />
                    <Input
                      placeholder="Tỉnh / Thành phố"
                      value={addrForm.province}
                      onChange={(e) =>
                        setAddrForm((p) => ({
                          ...p,
                          province: e.target.value,
                        }))
                      }
                      required
                    />
                    <Input
                      placeholder="Quận / Huyện"
                      value={addrForm.district}
                      onChange={(e) =>
                        setAddrForm((p) => ({
                          ...p,
                          district: e.target.value,
                        }))
                      }
                      required
                    />
                    <Input
                      placeholder="Phường / Xã"
                      value={addrForm.ward}
                      onChange={(e) =>
                        setAddrForm((p) => ({ ...p, ward: e.target.value }))
                      }
                      required
                    />
                    <Input
                      placeholder="Số nhà, tên đường"
                      value={addrForm.street}
                      onChange={(e) =>
                        setAddrForm((p) => ({ ...p, street: e.target.value }))
                      }
                      required
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAddAddress(false)}
                    >
                      Hủy
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={createAddressMutation.isPending}
                    >
                      {createAddressMutation.isPending
                        ? "Đang lưu..."
                        : "Lưu địa chỉ"}
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="size-4 text-primary" />
                Sản phẩm theo cửa hàng
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {preview.groups.map((group) => (
                <div
                  key={group.store.id}
                  className="overflow-hidden rounded-xl border"
                >
                  <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2.5 text-sm font-semibold">
                    <Store className="size-4 text-muted-foreground" />
                    {group.store.name}
                  </div>
                  <div className="divide-y">
                    {group.items.map((item) => (
                      <div
                        key={item.cartItemId}
                        className="flex items-center gap-3 px-4 py-3 text-sm"
                      >
                        <div className="relative size-14 shrink-0 overflow-hidden rounded-md border bg-muted">
                          <SafeImage
                            src={item.imageUrl}
                            alt={item.productName}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">
                            {item.productName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.variantName} · SL: {item.quantity}
                          </p>
                        </div>
                        <span className="shrink-0 font-semibold">
                          {formatVnd(item.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="border-t px-4 py-3">
                    <VoucherPicker
                      testId={group.store.slug}
                      title="Voucher của shop"
                      placeholder="Nhập mã của shop"
                      applied={group.shopVoucher}
                      options={availableVouchers.filter(
                        (v) => v.scope === "SHOP" && v.storeId === group.store.id,
                      )}
                      subtotal={group.subtotal}
                      pending={voucherMutation.isPending}
                      error={voucherErrors[group.store.id] ?? null}
                      onApply={(code) =>
                        applyVoucher(code, { kind: "shop", storeId: group.store.id })
                      }
                      onRemove={() =>
                        group.shopVoucher &&
                        removeVoucher(group.shopVoucher.code, {
                          kind: "shop",
                          storeId: group.store.id,
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 border-t bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                    <span>
                      Phí vận chuyển: {formatVnd(group.shippingFee)}
                      {group.shopDiscount + group.platformDiscount > 0
                        ? ` · Giảm: −${formatVnd(group.shopDiscount + group.platformDiscount)}`
                        : ""}
                    </span>
                    <span
                      className="font-semibold text-foreground"
                      data-testid={`checkout-store-total-${group.store.slug}`}
                    >
                      Tổng cửa hàng: {formatVnd(group.total)}
                    </span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="size-4 text-primary" />
                Phương thức thanh toán & Ghi chú
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                    paymentMethod === "COD"
                      ? "border-primary bg-primary/5"
                      : "hover:bg-muted/40",
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="COD"
                    checked={paymentMethod === "COD"}
                    onChange={() => setPaymentMethod("COD")}
                    className="mt-1 size-4 accent-primary"
                    data-testid="checkout-payment-cod"
                  />
                  <div className="text-sm">
                    <p className="font-semibold">Thanh toán khi nhận hàng (COD)</p>
                    <p className="text-xs text-muted-foreground">
                      Trả tiền mặt khi shipper giao hàng.
                    </p>
                  </div>
                </label>

                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                    paymentMethod === "VNPAY"
                      ? "border-primary bg-primary/5"
                      : "hover:bg-muted/40",
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="VNPAY"
                    checked={paymentMethod === "VNPAY"}
                    onChange={() => setPaymentMethod("VNPAY")}
                    className="mt-1 size-4 accent-primary"
                    data-testid="checkout-payment-vnpay"
                  />
                  <div className="text-sm">
                    <p className="font-semibold">Thanh toán online VNPay</p>
                    <p className="text-xs text-muted-foreground">
                      Chuyển hướng sang cổng thanh toán VNPay sandbox.
                    </p>
                  </div>
                </label>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="checkout-note" className="text-sm font-medium">
                  Ghi chú đơn hàng (tùy chọn)
                </label>
                <textarea
                  id="checkout-note"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ví dụ: Giao hàng giờ hành chính..."
                  className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
                  data-testid="checkout-note-input"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardContent className="pt-5">
              <VoucherPicker
                testId="platform"
                title="Mã giảm giá của sàn"
                placeholder="Nhập mã giảm giá"
                applied={preview.platformVoucher}
                options={availableVouchers.filter((v) => v.scope === "PLATFORM")}
                subtotal={preview.subtotal}
                pending={voucherMutation.isPending}
                error={voucherErrors.platform ?? null}
                onApply={(code) => applyVoucher(code, { kind: "platform" })}
                onRemove={() =>
                  preview.platformVoucher &&
                  removeVoucher(preview.platformVoucher.code, { kind: "platform" })
                }
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Chi tiết thanh toán</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Tạm tính ({preview.groups.length} cửa hàng)</span>
                  <span>{formatVnd(preview.subtotal)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Tổng phí vận chuyển</span>
                  <span>{formatVnd(preview.shippingFee)}</span>
                </div>
                {preview.shopDiscount > 0 ? (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Voucher của shop</span>
                    <span data-testid="checkout-shop-discount">
                      −{formatVnd(preview.shopDiscount)}
                    </span>
                  </div>
                ) : null}
                {preview.platformDiscount > 0 ? (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Mã giảm giá của sàn</span>
                    <span data-testid="checkout-platform-discount">
                      −{formatVnd(preview.platformDiscount)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t pt-2 text-base font-bold">
                  <span>Tổng thanh toán</span>
                  <span
                    className="text-primary"
                    data-testid="checkout-total-amount"
                  >
                    {formatVnd(preview.total)}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                size="lg"
                className="hidden w-full lg:inline-flex"
                disabled={
                  !selectedAddressId || createOrderMutation.isPending
                }
                onClick={handlePlaceOrder}
                data-testid="checkout-submit-button"
              >
                {createOrderMutation.isPending ? "Đang xử lý..." : "Đặt hàng"}
              </Button>
            </CardContent>
          </Card>
        </aside>
      </div>

      <MobileActionBar className="space-y-2">
        {/* Thông báo lỗi ở đầu trang có thể nằm ngoài màn hình khi bấm từ đây. */}
        {submitError ? (
          <p className="text-sm text-destructive">{submitError}</p>
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Tổng thanh toán</p>
            <p className="truncate text-lg font-bold text-primary">
              {formatVnd(preview.total)}
            </p>
          </div>
          <Button
            type="button"
            size="lg"
            className="h-11 px-6"
            disabled={!selectedAddressId || createOrderMutation.isPending}
            onClick={handlePlaceOrder}
            data-testid="checkout-mobile-submit-button"
          >
            {createOrderMutation.isPending ? "Đang xử lý..." : "Đặt hàng"}
          </Button>
        </div>
      </MobileActionBar>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
    >
      <CheckoutContent />
    </Suspense>
  );
}
