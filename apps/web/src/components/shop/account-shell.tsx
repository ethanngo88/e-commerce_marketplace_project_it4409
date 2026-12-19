"use client";

import {
  Bell,
  Heart,
  MapPin,
  MessageCircle,
  Package,
  Star,
  User,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";

const ACCOUNT_NAV = [
  { href: "/account", label: "Hồ sơ cá nhân", icon: User, exact: true },
  { href: "/account/addresses", label: "Sổ địa chỉ", icon: MapPin },
  { href: "/orders", label: "Đơn hàng của tôi", icon: Package },
  { href: "/messages", label: "Tin nhắn", icon: MessageCircle },
  { href: "/account/following", label: "Shop đang theo dõi", icon: Heart },
  { href: "/account/notifications", label: "Thông báo", icon: Bell },
  { href: "/account/reviews", label: "Đánh giá của tôi", icon: Star },
];

function AccountShellSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[240px_1fr]">
      <div className="h-64 animate-pulse rounded-xl bg-muted" />
      <div className="h-96 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}

function AccountShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, status, isAuthenticated } = useAuth();
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
  }, [status, pathname, router]);

  // Mobile: menu cuộn ngang, nên cuộn tới mục đang mở để nó không bị khuất.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    nav.scrollLeft =
      active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, [pathname, status]);

  if (status === "loading") {
    return <AccountShellSkeleton />;
  }

  if (!isAuthenticated || !user) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[240px_1fr]">
      <aside className="space-y-4">
        <Card size="sm">
          <CardContent className="space-y-4">
            <div className="border-b pb-3">
              <p className="truncate font-semibold">{user.fullName}</p>
              <p className="truncate text-xs text-muted-foreground">
                {user.email}
              </p>
            </div>
            <nav
              ref={navRef}
              className="relative flex flex-row gap-1 overflow-x-auto pb-1 md:flex-col md:pb-0"
            >
              {ACCOUNT_NAV.map((item) => {
                const Icon = item.icon;
                const active = item.exact
                  ? pathname === item.href
                  : pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </CardContent>
        </Card>
      </aside>

      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function AccountShell({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AccountShellSkeleton />}>
      <AccountShellInner>{children}</AccountShellInner>
    </Suspense>
  );
}
