import { preconnect } from "react-dom";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";

/** CDN của ảnh sản phẩm: Cloudinary (người bán tải lên) và Unsplash (dữ liệu mẫu). */
const IMAGE_CDNS = ["https://res.cloudinary.com", "https://images.unsplash.com"];

/** Bố cục khu vực mua sắm: trang chủ, sản phẩm, giỏ hàng, đơn hàng, tài khoản. */
export default function ShopLayout({ children }: { children: React.ReactNode }) {
  // Bắt tay DNS/TLS với CDN ngay khi nhận HTML, không đợi tới lúc gặp ảnh đầu tiên.
  IMAGE_CDNS.forEach((origin) => preconnect(origin));

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">{children}</main>
      <SiteFooter />
    </div>
  );
}
