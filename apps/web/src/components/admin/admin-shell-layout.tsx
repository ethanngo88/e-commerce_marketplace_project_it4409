"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  CreditCard,
  FileSpreadsheet,
  FolderTree,
  GalleryHorizontal,
  History,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquareWarning,
  Package,
  ShoppingBag,
  Store,
  Ticket,
  Users,
} from "lucide-react";
import {
  AdminAuthProvider,
  useAdminAuth,
} from "@/components/admin/admin-auth-provider";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { UserAvatar } from "@/components/user/user-avatar";
import {
  DashboardShell,
  type DashboardNavItem,
} from "@/components/dashboard/dashboard-shell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { AdminStatsOverview } from "@/types/admin";

function AdminWorkspaceGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, status, logout } = useAdminAuth();

  const overviewQuery = useQuery({
    queryKey: ["admin", "stats", "overview"],
    queryFn: ({ signal }) =>
      api.get<AdminStatsOverview>("/admin/stats/overview", { signal }),
    enabled: status === "authenticated" && pathname !== "/admin/login",
  });

  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  if (status === "loading" || status === "unauthenticated") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/20 p-4 text-sm text-muted-foreground">
        Đang kiểm tra phiên quản trị...
      </div>
    );
  }

  const navItems: DashboardNavItem[] = [
    { label: "Tổng quan", href: "/admin", icon: LayoutDashboard, exact: true },
    { label: "Người dùng", href: "/admin/users", icon: Users },
    {
      label: "Người bán",
      href: "/admin/sellers",
      icon: Store,
      badge: overviewQuery.data?.pendingSellerCount,
    },
    { label: "Danh mục", href: "/admin/categories", icon: FolderTree },
    { label: "Sản phẩm", href: "/admin/products", icon: Package },
    { label: "Đơn hàng", href: "/admin/orders", icon: ShoppingBag },
    { label: "Thanh toán", href: "/admin/payments", icon: CreditCard },
    { label: "Mã giảm giá", href: "/admin/vouchers", icon: Ticket },
    { label: "Đánh giá", href: "/admin/reviews", icon: MessageSquareWarning },
    { label: "Banner trang chủ", href: "/admin/banners", icon: GalleryHorizontal },
    { label: "Thông báo hệ thống", href: "/admin/announcements", icon: Megaphone },
    { label: "Xuất báo cáo", href: "/admin/reports", icon: FileSpreadsheet },
    { label: "Nhật ký thao tác", href: "/admin/audit-logs", icon: History },
  ];

  return (
    <DashboardShell
      brandTitle="Marketplace Admin"
      brandSubtitle="Quản trị hệ thống"
      brandHref="/admin"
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
            onClick={() => void logout()}
          >
            <LogOut className="size-3.5" />
            <span className="sr-only sm:not-sr-only">Đăng xuất</span>
          </Button>
        </div>
      }
      sidebarFooter={
        <Button asChild variant="ghost" size="sm" className="w-full justify-start">
          <Link href="/">← Về trang cửa hàng</Link>
        </Button>
      }
    >
      {children}
    </DashboardShell>
  );
}

export function AdminShellLayout({ children }: { children: ReactNode }) {
  return (
    <AdminAuthProvider>
      <AdminWorkspaceGate>{children}</AdminWorkspaceGate>
    </AdminAuthProvider>
  );
}
