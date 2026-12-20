import type { PublicBanner } from "@/types/admin";

/**
 * Banner dự phòng khi trang chủ không gọi được `GET /api/banners` (API tạm lỗi).
 * Trùng nội dung với 4 banner mà migration `admin_tools` thêm vào bảng `banners`.
 * Danh sách rỗng từ API nghĩa là Admin đã tắt hết banner: khi đó không dùng
 * danh sách này.
 */
export const DEFAULT_BANNERS: PublicBanner[] = [
  {
    id: "default-tech",
    eyebrow: "Tuần lễ công nghệ",
    title: "Nâng cấp góc công nghệ của bạn",
    description:
      "Tai nghe, củ sạc nhanh, cáp USB-C và pin dự phòng từ nhiều cửa hàng: thêm vào một giỏ, thanh toán một lần.",
    ctaLabel: "Mua ngay",
    linkUrl: "/products?categorySlug=dien-thoai-phu-kien",
    theme: "TECH",
    imageUrl: null,
  },
  {
    id: "default-fashion",
    eyebrow: "Thời trang nữ",
    title: "Diện mạo mới cho mỗi ngày",
    description:
      "Váy hoa, đầm công sở, áo len cổ lọ và túi tote từ các shop thời trang đã được kiểm duyệt.",
    ctaLabel: "Xem bộ sưu tập",
    linkUrl: "/products?categorySlug=thoi-trang-nu",
    theme: "FASHION",
    imageUrl: null,
  },
  {
    id: "default-books",
    eyebrow: "Góc đọc sách",
    title: "Một cuốn sách hay cho cuối tuần",
    description:
      "Tiểu thuyết, truyện ngắn và sách kỹ năng giao tiếp, quản lý thời gian.",
    ctaLabel: "Khám phá sách",
    linkUrl: "/products?categorySlug=sach",
    theme: "BOOKS",
    imageUrl: null,
  },
  {
    id: "default-seller",
    eyebrow: "Dành cho người bán",
    title: "Mở cửa hàng của bạn trên Marketplace",
    description:
      "Đăng ký người bán, chờ quản trị viên duyệt, rồi tự quản lý sản phẩm, tồn kho và đơn hàng.",
    ctaLabel: "Đăng ký bán hàng",
    linkUrl: "/seller/register",
    theme: "SELLER",
    imageUrl: null,
  },
];
