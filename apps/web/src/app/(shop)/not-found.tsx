import type { Metadata } from "next";
import { RouteNotFound } from "@/components/layout/route-not-found";

export const metadata: Metadata = {
  title: "Không tìm thấy nội dung",
  robots: { index: false, follow: true },
};

/** 404 trong khu vực mua sắm: sản phẩm hoặc cửa hàng không tồn tại/đã bị ẩn. */
export default function ShopNotFound() {
  return (
    <RouteNotFound
      title="Không tìm thấy nội dung"
      description="Sản phẩm hoặc cửa hàng này không còn được bán, hoặc đường dẫn không đúng."
    />
  );
}
