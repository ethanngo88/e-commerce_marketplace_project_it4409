# T-04 – Wireframe các màn hình Customer chính

- **Task:** T-04 (P1) theo [01 – Project Overview](../01_Project_Overview.md) mục 7.1.
- **Phạm vi:** 6 màn hình cốt lõi phía người mua (Customer). Giao diện Seller Center (`T-27`) và Admin Dashboard (`T-28`) dùng chung khung bảng dữ liệu & biểu mẫu (`DashboardShell`, `DataTable`, `StatCard`, `ActionDialog`) nên không vẽ wireframe riêng theo đúng thỏa thuận ở doc 01.
- **Định dạng:** SVG vector (hiển thị trực tiếp trên GitHub và trình duyệt, nhẹ, dễ cập nhật).

| # | Màn hình | Route Next.js | API chính | File |
|---|---|---|---|---|
| 1 | Trang chủ | `/` | `GET /api/categories`, `GET /api/products` | [01-home.svg](01-home.svg) |
| 2 | Danh sách & Tìm kiếm sản phẩm | `/products` | `GET /api/products`, `GET /api/categories` | [02-product-listing.svg](02-product-listing.svg) |
| 3 | Chi tiết sản phẩm | `/products/[slug]` | `GET /api/products/:slug`, `GET /api/products/:id/reviews`, `POST /api/cart/items` | [03-product-detail.svg](03-product-detail.svg) |
| 4 | Giỏ hàng nhiều người bán | `/cart` | `GET/POST/PATCH/DELETE /api/cart/items` | [04-cart.svg](04-cart.svg) |
| 5 | Thanh toán & Tách đơn | `/checkout`, `/checkout/result` | `GET /api/users/me/addresses`, `POST /api/orders`, `GET /api/payments/vnpay/return` | [05-checkout.svg](05-checkout.svg) |
| 6 | Đơn hàng & Đánh giá | `/orders`, `/orders/[id]` | `GET /api/orders`, `POST /api/seller-orders/:id/complete`, `POST /cancel`, `POST /api/reviews` | [06-orders.svg](06-orders.svg) |

---

## 1. Trang chủ (`/`)

![Wireframe Trang chủ](01-home.svg)

## 2. Danh sách & Tìm kiếm sản phẩm (`/products`)

![Wireframe Danh sách sản phẩm](02-product-listing.svg)

## 3. Chi tiết sản phẩm (`/products/[slug]`)

![Wireframe Chi tiết sản phẩm](03-product-detail.svg)

## 4. Giỏ hàng nhiều người bán (`/cart`)

![Wireframe Giỏ hàng](04-cart.svg)

## 5. Thanh toán & Tách đơn (`/checkout`)

![Wireframe Thanh toán](05-checkout.svg)

## 6. Đơn hàng & Đánh giá (`/orders`)

![Wireframe Đơn hàng](06-orders.svg)
