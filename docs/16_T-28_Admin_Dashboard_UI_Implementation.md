# 16 – T-28 (Admin Dashboard UI & Khung Dashboard dùng chung): tổng kết triển khai

- **Phạm vi:** Task **T-28 (M1, P1)** theo [01 – Project Overview](01_Project_Overview.md) mục 7.2:
  - Dựng **khung dashboard dùng chung** (sidebar responsive, bảng dữ liệu phân trang, thẻ KPI, badge trạng thái, biểu đồ doanh thu, hộp thoại thao tác) để tái sử dụng cho cả **Admin Dashboard (T-28)** và **Seller Center (T-27)**.
  - Xây dựng toàn bộ khu vực quản trị `/admin/*` (9 trang) kèm xác thực vai trò `ADMIN` và chuông thông báo polling 30 giây.
- **Nhánh & commit:**
  - `feature/T-28-admin-dashboard-ui` (tách sạch từ `develop` tại `5c5d939`, chỉ chứa thay đổi trong `apps/web/` và tài liệu này):
    - `50e415b`: khung dashboard dùng chung (`components/dashboard/*`, `types/admin.ts`, `lib/format.ts`).
    - `5ac04f6`: toàn bộ giao diện Admin Dashboard (`/admin/*`, `AdminAuthProvider`, `NotificationBell`).
    - Commit bổ sung tài liệu tổng kết này.
- **Thời gian thực hiện:** 29/11/2026.
- **Trạng thái:** đã hoàn thành mã nguồn, pass `lint`, `typecheck`, `next build` (Next.js 16.4.6 Turbopack), kiểm tra live 10/10 route trên `next start` và kiểm thử tích hợp full-stack với Backend + PostgreSQL 16 + Redis 7 thật.

---

## 1. Khung Dashboard dùng chung (`apps/web/src/components/dashboard/`)

Tất cả component đều dùng thuần Tailwind CSS v4 + shadcn/ui + `lucide-react` có sẵn từ T-07 (**không cài thêm dependency mới** vào `package.json`), sẵn sàng cho **M2** tái sử dụng khi triển khai **Seller Center (T-27)**:

| File | Thành phần | Mục đích & API chính |
|---|---|---|
| `components/dashboard/dashboard-shell.tsx` | `DashboardShell` | Bố cục sidebar cố định trên desktop + drawer di động, topbar sticky, tự highlight route đang mở, hỗ trợ `badge` đếm số (ví dụ số seller chờ duyệt), `headerRight` và `sidebarFooter`. |
| `components/dashboard/stat-card.tsx` | `StatCard` | Thẻ KPI hiển thị tiêu đề, giá trị, mô tả, icon, trạng thái `highlight` cảnh báo và skeleton khi đang tải. |
| `components/dashboard/data-table.tsx` | `DataTable<T>` | Bảng dữ liệu generic có kiểu hóa cột (`DataTableColumn<T>[]`), trạng thái loading skeleton / lỗi / rỗng và thanh phân trang khớp chuẩn `PaginationMeta` của backend (`Paginated<T>`). |
| `components/dashboard/status-badge.tsx` | `StatusBadge` | Hiển thị badge tiếng Việt thống nhất màu sắc cho mọi enum trạng thái (`UserStatus`, `SellerStatus`, `ProductStatus`, `OrderStatus`, `SellerOrderStatus`, `PaymentStatus`). |
| `components/dashboard/revenue-bar-chart.tsx` | `RevenueBarChart` | Biểu đồ cột doanh thu theo ngày thuần HTML/CSS responsive (không cần thư viện chart nặng), có hover hiển thị ngày, doanh thu VND và số đơn hoàn tất. |
| `components/dashboard/action-dialog.tsx` | `ActionDialog` | Hộp thoại modal hỗ trợ phím `Escape` và click nền để đóng, dùng cho xác nhận khóa/cấm, nhập lý do từ chối/hủy đơn và form tạo/sửa danh mục. |
| `lib/format.ts` | `formatVnd`, `formatNumber`, `formatDate`, `formatDateTime`, `isoDaysAgo`, `isoToday` | Hàm định dạng tiền tệ VND và thời gian tiếng Việt dùng chung. |
| `types/admin.ts` | TypeScript interfaces | Khớp 100% hợp đồng JSON của T-10, T-12, T-13, T-21 và T-22 theo [doc 05](05_API_Documentation.md). |

### Hướng dẫn nhanh cho M2 tái sử dụng cho Seller Center (T-27)

```tsx
import { DashboardShell, type DashboardNavItem } from "@/components/dashboard/dashboard-shell";
import { DataTable } from "@/components/dashboard/data-table";
import { StatCard } from "@/components/dashboard/stat-card";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { RevenueBarChart } from "@/components/dashboard/revenue-bar-chart";
```

Chỉ cần truyền danh sách `navItems` của `/seller/*` vào `DashboardShell` là có ngay bố cục thống nhất với Admin Dashboard.

---

## 2. Xác thực Admin & Thông báo (`apps/web/src/components/admin/`)

Cập nhật 20/12/2026: trang Admin dùng chung `AuthProvider` (`contexts/auth-context.tsx`) với trang mua hàng, nên `admin-auth-provider.tsx` đã được xóa. `AdminShellLayout` kiểm tra role ADMIN. Chuông thông báo nằm ở `components/notifications/`.

| File | Vai trò & quyết định thiết kế |
|---|---|
| `components/admin/admin-auth-provider.tsx` | Context quản lý phiên đăng nhập riêng cho khu vực `/admin/*`, dùng [api.ts](../apps/web/src/lib/api.ts) (access token giữ trong bộ nhớ, refresh token trong cookie `httpOnly`, không dùng `localStorage` theo [doc 03](03_System_Architecture.md) mục 7). Tự phục hồi phiên qua `POST /api/auth/refresh` + `GET /api/auth/me`, kiểm tra bắt buộc `roles.includes("ADMIN")`, tự chuyển hướng về `/admin/login` khi hết phiên hoặc không đủ quyền. Độc lập hoàn toàn với thư mục `(auth)` của M2 (T-23). |
| `components/admin/notification-bell.tsx` | Chuông thông báo trên topbar, kết nối T-21: polling `GET /api/notifications/unread-count` mỗi **30 giây** (doc 03 mục 6.13), mở popover xem danh sách 10 thông báo mới nhất, hỗ trợ đánh dấu từng mục đã đọc và "Đọc tất cả". |
| `components/admin/admin-shell-layout.tsx` | Bọc toàn bộ route `/admin/*` bằng `AdminAuthProvider` + `DashboardShell` (bỏ qua shell ở `/admin/login`), tự nạp `pendingSellerCount` để hiện badge trên mục "Người bán". |

---

## 3. Danh sách 9 trang quản trị (`apps/web/src/app/admin/`)

| Route | File | Endpoint Backend kết nối | Tính năng chính |
|---|---|---|---|
| `/admin/login` | `app/admin/login/page.tsx` | `POST /api/auth/login`, `POST /api/auth/logout` | Form đăng nhập quản trị viên, từ chối nếu tài khoản không có role `ADMIN`, hiển thị lỗi tiếng Việt từ `ApiError`. |
| `/admin` | `app/admin/page.tsx` | `GET /api/admin/stats/overview`, `/revenue`, `/top-stores` | 6 thẻ KPI tổng quan, banner nhắc duyệt khi có seller `PENDING`, bộ chọn khung thời gian 7/30/90 ngày, biểu đồ doanh thu ngày và bảng Top 5 cửa hàng. |
| `/admin/users` | `app/admin/users/page.tsx` | `GET /api/admin/users`, `PATCH /api/admin/users/:id/status` | Tìm kiếm theo email/tên, lọc theo `role` và `status`, khóa/mở khóa tài khoản có hộp thoại xác nhận (vô hiệu hóa nút tự khóa tài khoản đang đăng nhập). |
| `/admin/sellers` | `app/admin/sellers/page.tsx` | `GET /api/admin/sellers`, `PATCH /api/admin/sellers/:id/status` | Tab lọc theo trạng thái (mặc định mở `PENDING`), tìm kiếm, duyệt (`APPROVED`), từ chối (`REJECTED`) / tạm ngưng (`SUSPENDED`) kèm hộp thoại bắt buộc nhập lý do, mở lại (`APPROVED`). |
| `/admin/categories` | `app/admin/categories/page.tsx` | `GET/POST /api/admin/categories`, `PATCH/DELETE /api/admin/categories/:id` | Hiển thị cây danh mục 2 cấp kèm `slug`, trạng thái bật/tắt, `productCount`; thêm danh mục gốc / danh mục con, sửa tên/thứ tự/trạng thái, xóa có hiển thị rõ lỗi ràng buộc (còn con/còn SP). |
| `/admin/products` | `app/admin/products/page.tsx` | `GET /api/admin/products`, `PATCH /api/admin/products/:id/status` | Tìm kiếm, lọc trạng thái (`ACTIVE`/`DRAFT`/`HIDDEN`/`BANNED`), cấm bán (`BANNED`, tùy chọn lý do) và gỡ cấm đưa về `HIDDEN`. |
| `/admin/orders` | `app/admin/orders/page.tsx` | `GET /api/admin/orders`, `GET /api/admin/orders/:id`, `POST /api/admin/seller-orders/:id/cancel`, `POST /api/admin/seller-orders/:id/complete` | Danh sách đơn nhiều người bán, modal chi tiết từng kiện `sellerOrders` & `items`, hủy kiện `PENDING`/`CONFIRMED` (bắt buộc nhập lý do, hoàn kho) và hoàn tất kiện `DELIVERED` thay khách. |
| `/admin/payments` | `app/admin/payments/page.tsx` | `GET /api/admin/payments`, `PATCH /api/admin/payments/:id/refund` | Lọc theo trạng thái thanh toán (có tab `Chờ hoàn tiền`), xác nhận hoàn tiền thủ công `REFUND_PENDING → REFUNDED` kèm ghi chú tùy chọn. |
| `/admin/reviews` | `app/admin/reviews/page.tsx` | `GET /api/admin/reviews`, `PATCH /api/admin/reviews/:id/visibility` | Lọc tất cả / đang hiển thị / đã ẩn, bấm ẩn hoặc hiện lại đánh giá (tự động tính lại rating sản phẩm phía backend). |

---

## 4. Kết quả kiểm chứng

| Hạng mục | Lệnh / kịch bản kiểm tra | Kết quả |
|---|---|---|
| Frontend Lint | `npm run lint` (`apps/web`) | ✅ Pass (0 lỗi, 0 cảnh báo) |
| Frontend Typecheck | `npm run typecheck` (`next typegen && tsc --noEmit`) | ✅ Pass |
| Production Build | `npm run build` (Next.js 16.4.6 Turbopack + Cache Components) | ✅ Pass (**13/13** route biên dịch sạch) |
| Live Next.js Server | Khởi chạy `next start` và kiểm tra toàn bộ route | ✅ **10/10 route trả HTTP 200** (`/`, `/admin/login`, `/admin` và 7 trang quản trị) |
| Tích hợp Full-Stack live | Chạy đồng thời Next.js (`T-28`) + NestJS (`T-21/T-22`) + PostgreSQL 16 + Redis 7 | ✅ Pass: CORS (`CORS_ORIGIN` + `Access-Control-Allow-Credentials: true`), đăng nhập Admin nhận cookie `httpOnly` và **13/13 endpoint** của giao diện Admin trả `200 success: true` |

---

## 5. Lưu ý tích hợp & không xung đột với M2

- Nhánh `feature/T-28-admin-dashboard-ui` **tách trực tiếp từ `develop`**, không sửa bất kỳ file nào trong `apps/web/src/app/(auth)/`, `apps/web/src/app/(shop)/`, `apps/web/src/app/seller/` hay `apps/api/` — đảm bảo merge vào `develop` theo bất kỳ thứ tự nào đều **không xung đột** với M2, M3 và M4.
- Khi M2 hoàn thiện trang `/login` chung (T-23), khu vực `/admin` vẫn chạy song song bình thường hoặc có thể nối chung sang `AuthContext` toàn cục nếu nhóm thống nhất sau này.
- Để chạy thử toàn bộ giao diện Admin ở máy local: khởi chạy PostgreSQL + Redis (`docker compose up -d postgres redis`), chạy Backend ở nhánh có `T-10 → T-22` trên cổng `4000`, chạy Frontend `npm run dev` trên cổng `3000` và truy cập `http://localhost:3000/admin/login` (tài khoản seed `admin@example.com` / `SEED_USER_PASSWORD`).
