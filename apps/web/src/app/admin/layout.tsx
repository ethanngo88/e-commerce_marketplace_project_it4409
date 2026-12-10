import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminShellLayout } from "@/components/admin/admin-shell-layout";

export const metadata: Metadata = {
  title: "Quản trị hệ thống",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShellLayout>{children}</AdminShellLayout>;
}
