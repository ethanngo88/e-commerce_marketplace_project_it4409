import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminShellLayout } from "@/components/admin/admin-shell-layout";

export const metadata: Metadata = {
  title: "Quản trị hệ thống",
  // Khu vực cần đăng nhập: chặn lập chỉ mục (xem thêm app/robots.ts).
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShellLayout>{children}</AdminShellLayout>;
}
