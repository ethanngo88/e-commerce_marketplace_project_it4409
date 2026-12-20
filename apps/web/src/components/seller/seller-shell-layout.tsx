"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
  Ticket,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useChatUnreadCount } from "@/components/chat/chat-unread";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { UserAvatar } from "@/components/user/user-avatar";
import {
  DashboardShell,
  type DashboardNavItem,
} from "@/components/dashboard/dashboard-shell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError, refreshAccessToken } from "@/lib/api";
import type { SellerStatsOverview, SellerWithStore } from "@/types/seller";

interface SellerProfileContextValue {
  profile: SellerWithStore;
  refreshSellerProfile: () => Promise<SellerWithStore | null>;
}

const SellerProfileContext = createContext<SellerProfileContextValue | null>(
  null,
);

export function useSellerProfile(): SellerProfileContextValue {
  const ctx = useContext(SellerProfileContext);
  if (!ctx) {
    throw new Error(
      "useSellerProfile phải được dùng bên trong SellerShellLayout",
    );
  }
  return ctx;
}

interface GateResult {
  userId: string;
  state: "approved" | "redirecting" | "error";
  profile: SellerWithStore | null;
  error: string | null;
}

function SellerShellContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, status: authStatus, logout, refreshUser } = useAuth();

  const isRegisterRoute = pathname === "/seller/register";
  const userId = user?.id ?? null;

  const userRolesRef = useRef<string[]>(user?.roles ?? []);
  useEffect(() => {
    userRolesRef.current = user?.roles ?? [];
  }, [user?.roles]);

  const [gateResult, setGateResult] = useState<GateResult | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  // Chuyển hướng về trang đăng nhập nếu chưa đăng nhập
  useEffect(() => {
    if (authStatus === "unauthenticated") {
      const target = pathname.startsWith("/seller") ? pathname : "/seller";
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
    }
  }, [authStatus, pathname, router]);

  // Kiểm tra hồ sơ người bán & đồng bộ role SELLER cho mọi route ngoài /seller/register
  useEffect(() => {
    if (authStatus !== "authenticated" || !userId || isRegisterRoute) {
      return;
    }

    const activeUserId = userId;
    let cancelled = false;

    async function verifyApprovedSeller() {
      try {
        const res = await api.get<SellerWithStore>("/sellers/me");
        if (cancelled) return;

        if (res.seller.status !== "APPROVED") {
          setGateResult({
            userId: activeUserId,
            state: "redirecting",
            profile: null,
            error: null,
          });
          router.replace("/seller/register");
          return;
        }

        // Nếu hồ sơ vừa được Admin duyệt nhưng access token cũ chưa có role SELLER,
        // làm mới token và user trước khi render trang con gọi /api/seller/*.
        if (!userRolesRef.current.includes("SELLER")) {
          await refreshAccessToken();
          await refreshUser();
          if (cancelled) return;
        }

        setGateResult({
          userId: activeUserId,
          state: "approved",
          profile: res,
          error: null,
        });
      } catch (error) {
        if (cancelled) return;
        if (
          error instanceof ApiError &&
          (error.status === 404 || error.code === "SELLER_NOT_FOUND")
        ) {
          setGateResult({
            userId: activeUserId,
            state: "redirecting",
            profile: null,
            error: null,
          });
          router.replace("/seller/register");
          return;
        }
        setGateResult({
          userId: activeUserId,
          state: "error",
          profile: null,
          error:
            error instanceof ApiError
              ? error.message
              : "Không thể xác minh tài khoản người bán",
        });
      }
    }

    void verifyApprovedSeller();

    return () => {
      cancelled = true;
    };
  }, [authStatus, userId, isRegisterRoute, router, refreshUser, retryTick]);

  const refreshSellerProfile = useCallback(async () => {
    try {
      const res = await api.get<SellerWithStore>("/sellers/me");
      if (userId) {
        setGateResult({
          userId,
          state: "approved",
          profile: res,
          error: null,
        });
      }
      return res;
    } catch {
      return null;
    }
  }, [userId]);

  const currentGate =
    userId && gateResult?.userId === userId ? gateResult : null;
  const gateState: "checking" | GateResult["state"] =
    currentGate?.state ?? "checking";
  const gateError = currentGate?.error ?? null;
  const sellerProfile = currentGate?.profile ?? null;

  const overviewQuery = useQuery({
    queryKey: ["seller", "stats", "overview", "nav-badge"],
    queryFn: ({ signal }) =>
      api.get<SellerStatsOverview>("/seller/stats/overview", { signal }),
    enabled:
      authStatus === "authenticated" &&
      !isRegisterRoute &&
      gateState === "approved",
  });

  const chatUnreadQuery = useChatUnreadCount(
    "seller",
    authStatus === "authenticated" &&
      !isRegisterRoute &&
      gateState === "approved",
  );

  if (authStatus === "loading" || authStatus === "unauthenticated") {
    return (
      <div
        data-testid="seller-gate-loading"
        className="flex min-h-screen items-center justify-center bg-muted/20 p-4 text-sm text-muted-foreground"
      >
        Đang kiểm tra tài khoản người bán...
      </div>
    );
  }

  // Trang /seller/register không yêu cầu APPROVED seller
  if (isRegisterRoute) {
    return (
      <div className="min-h-screen bg-muted/20">
        <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
            <div className="flex items-center gap-3">
              <Link href="/" className="text-base font-bold tracking-tight">
                Marketplace
              </Link>
              <span className="text-xs text-muted-foreground">
                · Kênh người bán
              </span>
            </div>
            <div className="flex items-center gap-2">
              <NotificationBell />
              <UserAvatar src={user?.avatarUrl} name={user?.fullName} size={28} />
              <div className="hidden text-right sm:block">
                <p className="text-xs font-medium leading-tight">
                  {user?.fullName}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {user?.email}
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/">← Về trang cửa hàng</Link>
              </Button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-8">{children}</main>
      </div>
    );
  }

  if (gateState === "error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-muted/20 p-4 text-center">
        <p className="text-sm font-medium text-destructive">
          {gateError ?? "Không thể kiểm tra tài khoản người bán."}
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setGateResult(null);
              setRetryTick((prev) => prev + 1);
            }}
          >
            <RefreshCw className="size-3.5" />
            Thử lại
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/">Về trang chủ</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (gateState !== "approved" || !sellerProfile) {
    return (
      <div
        data-testid="seller-gate-loading"
        className="flex min-h-screen items-center justify-center bg-muted/20 p-4 text-sm text-muted-foreground"
      >
        Đang kiểm tra tài khoản người bán...
      </div>
    );
  }

  const navItems: DashboardNavItem[] = [
    { label: "Tổng quan", href: "/seller", icon: LayoutDashboard, exact: true },
    { label: "Sản phẩm", href: "/seller/products", icon: Package },
    { label: "Tồn kho", href: "/seller/inventory", icon: Boxes },
    {
      label: "Đơn hàng",
      href: "/seller/orders",
      icon: ShoppingBag,
      badge: overviewQuery.data?.pendingOrderCount,
    },
    {
      label: "Tin nhắn",
      href: "/seller/messages",
      icon: MessageCircle,
      badge: chatUnreadQuery.data?.conversations,
    },
    { label: "Mã giảm giá", href: "/seller/vouchers", icon: Ticket },
    { label: "Người theo dõi", href: "/seller/followers", icon: Users },
    { label: "Cửa hàng", href: "/seller/store", icon: Store },
  ];

  return (
    <SellerProfileContext.Provider
      value={{ profile: sellerProfile, refreshSellerProfile }}
    >
      <DashboardShell
        brandTitle="Seller Center"
        brandSubtitle={sellerProfile.store.name}
        brandHref="/seller"
        navItems={navItems}
        headerRight={
          <div className="flex items-center gap-2">
            <NotificationBell />
            <UserAvatar src={user?.avatarUrl} name={user?.fullName} size={28} />
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium leading-tight">
                {user?.fullName}
              </p>
              <p className="text-[11px] text-muted-foreground">{user?.email}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="seller-logout-btn"
              onClick={() => {
                void logout().then(() => {
                  router.replace("/login");
                });
              }}
            >
              <LogOut className="size-3.5" />
              <span className="sr-only sm:not-sr-only">Đăng xuất</span>
            </Button>
          </div>
        }
        sidebarFooter={
          <div className="space-y-1">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="w-full justify-start"
            >
              <Link href={`/stores/${sellerProfile.store.slug}`}>
                <ExternalLink className="size-3.5" />
                Xem trang cửa hàng
              </Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="w-full justify-start"
            >
              <Link href="/">← Về trang mua sắm</Link>
            </Button>
          </div>
        }
      >
        {children}
      </DashboardShell>
    </SellerProfileContext.Provider>
  );
}

export function SellerShellLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div
          data-testid="seller-gate-loading"
          className="flex min-h-screen items-center justify-center bg-muted/20 p-4 text-sm text-muted-foreground"
        >
          Đang kiểm tra tài khoản người bán...
        </div>
      }
    >
      <SellerShellContent>{children}</SellerShellContent>
    </Suspense>
  );
}
