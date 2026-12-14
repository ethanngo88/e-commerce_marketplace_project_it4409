import type { Metadata } from "next";
import { RouteNotFound } from "@/components/layout/route-not-found";

export const metadata: Metadata = {
  title: "Không tìm thấy trang",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return <RouteNotFound />;
}
