import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SellerShellLayout } from "@/components/seller/seller-shell-layout";

export const metadata: Metadata = {
  title: {
    default: "Kênh người bán",
    template: "%s | Seller Center",
  },
  robots: { index: false, follow: false },
};

export default function SellerLayout({ children }: { children: ReactNode }) {
  return <SellerShellLayout>{children}</SellerShellLayout>;
}
