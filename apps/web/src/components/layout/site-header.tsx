"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  LogOut,
  Package,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChatHeaderLink } from "@/components/chat/chat-unread";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { UserAvatar } from "@/components/user/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import { api } from "@/lib/api";
import type { Cart } from "@/types/shop";

/**
 * Header khu vực mua sắm (T-23..T-26).
 * Responsive từ 360px trở lên: thanh tìm kiếm tự xuống hàng trên mobile.
 */
export function SiteHeader() {
  const router = useRouter();
  const { user, status, isAuthenticated, hasRole, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const canShop = isAuthenticated && hasRole("CUSTOMER");
  const isAdmin = isAuthenticated && hasRole("ADMIN");
  // Tài khoản chỉ có role ADMIN không mua hàng, không mở shop: thay lối vào kênh người bán.
  const showShopperLinks = !isAdmin || canShop;

  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: ({ signal }) => api.get<Cart>("/cart", { signal }),
    enabled: canShop,
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const itemCount = canShop ? (cartQuery.data?.itemCount ?? 0) : 0;
  const itemCountLabel = itemCount > 99 ? "99+" : String(itemCount);

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 md:h-16 md:flex-nowrap md:py-0">
        <Link
          href="/"
          className="order-1 flex shrink-0 items-center gap-2 text-base font-bold tracking-tight sm:text-lg"
          data-testid="header-logo"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
            M
          </span>
          <span className="max-[359px]:sr-only">Marketplace</span>
        </Link>

        {/* Form GET thường: hỗ trợ cả SSR/progressive enhancement */}
        <form
          action="/products"
          role="search"
          className="order-3 flex w-full items-center gap-1.5 md:order-2 md:mx-4 md:flex-1 md:max-w-xl"
        >
          <label htmlFor="site-search" className="sr-only">
            Tìm kiếm sản phẩm
          </label>
          <Input
            id="site-search"
            name="q"
            type="search"
            maxLength={100}
            placeholder="Tìm sản phẩm, ví dụ: áo thun"
            className="h-9 flex-1"
            data-testid="header-search-input"
          />
          <Button
            type="submit"
            size="icon"
            className="size-9 shrink-0 pointer-coarse:size-9"
            aria-label="Tìm kiếm"
            data-testid="header-search-submit"
          >
            <Search className="size-4" />
          </Button>
        </form>

        <nav className="order-2 flex items-center sm:gap-1 md:order-3 md:gap-1.5">
          {isAdmin ? (
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin" data-testid="header-admin-link">
                <ShieldCheck className="size-4" />
                <span className="hidden sm:inline">Trang quản trị</span>
              </Link>
            </Button>
          ) : null}

          {showShopperLinks ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden lg:inline-flex"
            >
              <Link href="/seller" data-testid="header-seller-link">
                <Store className="size-4" />
                Kênh người bán
              </Link>
            </Button>
          ) : null}

          <Button
            asChild
            variant="ghost"
            size="icon"
            aria-label={
              itemCount > 0 ? `Giỏ hàng, ${itemCountLabel} sản phẩm` : "Giỏ hàng"
            }
            className="relative"
          >
            <Link href="/cart" data-testid="header-cart-link">
              <ShoppingCart className="size-4" />
              {itemCount > 0 ? (
                <span
                  data-testid="header-cart-badge"
                  className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
                >
                  {itemCountLabel}
                </span>
              ) : null}
            </Link>
          </Button>

          {canShop ? <ChatHeaderLink /> : null}

          {isAuthenticated ? <NotificationBell /> : null}

          {status === "loading" ? (
            <div className="h-8 w-20 animate-pulse rounded-lg bg-muted" />
          ) : isAuthenticated && user ? (
            <div ref={menuRef} className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="gap-1.5 px-2.5 pointer-coarse:h-9"
                aria-expanded={menuOpen}
                data-testid="header-user-menu-trigger"
              >
                <span className="sr-only">Menu tài khoản</span>
                <UserAvatar
                  src={user.avatarUrl}
                  name={user.fullName}
                  size={20}
                />
                <span className="hidden max-w-[120px] truncate sm:inline">
                  {user.fullName}
                </span>
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </Button>

              {menuOpen ? (
                <div
                  className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
                  data-testid="header-user-menu"
                >
                  <div className="border-b px-2.5 py-2 text-xs">
                    <p className="truncate font-semibold text-foreground">
                      {user.fullName}
                    </p>
                    <p className="truncate text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                  <div className="mt-1 flex flex-col gap-0.5">
                    {isAdmin ? (
                      <Link
                        href="/admin"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-muted"
                        data-testid="header-menu-admin-link"
                      >
                        <ShieldCheck className="size-4 text-muted-foreground" />
                        Trang quản trị
                      </Link>
                    ) : null}
                    <Link
                      href="/account"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-muted"
                    >
                      <User className="size-4 text-muted-foreground" />
                      Tài khoản
                    </Link>
                    {showShopperLinks ? (
                      <>
                        <Link
                          href="/orders"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-muted"
                        >
                          <Package className="size-4 text-muted-foreground" />
                          Đơn hàng của tôi
                        </Link>
                        <Link
                          href="/seller"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-muted"
                        >
                          <Store className="size-4 text-muted-foreground" />
                          Kênh người bán
                        </Link>
                      </>
                    ) : null}
                  </div>
                  <div className="mt-1 border-t pt-1">
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-destructive hover:bg-destructive/10"
                      data-testid="header-logout-button"
                    >
                      <LogOut className="size-4" />
                      Đăng xuất
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Button asChild variant="ghost" size="sm">
                <Link href="/login" data-testid="header-login-link">
                  Đăng nhập
                </Link>
              </Button>
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link href="/register" data-testid="header-register-link">
                  Đăng ký
                </Link>
              </Button>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
