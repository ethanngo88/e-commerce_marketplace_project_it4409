# 17 – Hoàn thiện frontend: rà soát và bổ sung phần còn thiếu

- **Phạm vi:** phần giao diện của **T-33 (sửa lỗi tích hợp, cả nhóm)** theo [01 – Project Overview](01_Project_Overview.md) mục 7.3, sau khi **T-07, T-23–T-28** đã merge vào `develop`. Tài liệu này ghi lại:
  1. kết quả rà soát toàn bộ `apps/web` theo use case ([doc 06](06_Use_Cases.md)) và kiến trúc frontend ([doc 03](03_System_Architecture.md) mục 7);
  2. những phần còn thiếu đã bổ sung trong nhánh `fix/T-33-frontend-completion`;
  3. bốn điểm lệch giữa tài liệu và mã nguồn, kèm lý do, để nhóm quyết định.
- **Không thay đổi:** backend, Prisma schema, hợp đồng API. Mọi chức năng đã có của T-23–T-28 giữ nguyên hành vi.
- **Trạng thái:** `npm run lint`, `npm run typecheck`, `npm run build` (Next.js 16.4.6) pass; kiểm tra live `robots.txt`, `sitemap.xml`, trang 404 và thẻ meta bằng `next start`.

---

## 1. Rà soát: 30 use case đều đã có giao diện

Frontend trước thay đổi này đã phủ hết use case trong [doc 06](06_Use_Cases.md) mục 4. Bảng dưới là kết quả đối chiếu từng use case với route thật trong `apps/web/src/app`:

| Use case | Route | Use case | Route |
|---|---|---|---|
| UC-01 Đăng ký | `/register` | UC-20 Quản lý store | `/seller/store` |
| UC-02 Đăng nhập | `/login`, `/admin/login` | UC-21 Đăng bán sản phẩm | `/seller/products/new` |
| UC-03 Tìm kiếm, lọc | `/products` | UC-22 Sửa, ẩn, xóa sản phẩm | `/seller/products`, `/seller/products/[id]` |
| UC-04 Chi tiết sản phẩm | `/products/[slug]` | UC-23 Cập nhật giá, tồn kho | `/seller/inventory`, `/seller/products/[id]` |
| UC-05 Trang store | `/stores/[slug]` | UC-24 Đơn hàng của store | `/seller/orders` |
| UC-06 Hồ sơ, địa chỉ | `/account`, `/account/addresses` | UC-25 Xử lý đơn hàng | `/seller/orders/[id]` |
| UC-07 Giỏ hàng | `/cart` | UC-26 Hủy đơn (Seller) | `/seller/orders/[id]` |
| UC-08 Đặt hàng | `/checkout` | UC-27 Xem doanh thu | `/seller` |
| UC-09 Thanh toán online | `/checkout`, `/checkout/result` | UC-30 Quản lý tài khoản | `/admin/users` |
| UC-10 Theo dõi đơn hàng | `/orders`, `/orders/[id]` | UC-31 Duyệt người bán | `/admin/sellers` |
| UC-11 Hủy đơn hàng | `/orders/[id]` | UC-32 Tạm ngưng người bán | `/admin/sellers` |
| UC-12 Xác nhận đã nhận | `/orders/[id]` | UC-33 Kiểm duyệt sản phẩm | `/admin/products` |
| UC-13 Đánh giá sản phẩm | `/orders/[id]`, `/account/reviews` | UC-34 Quản lý danh mục | `/admin/categories` |
| UC-14 Xem thông báo | `/account/notifications` + chuông | UC-35 Quản lý đơn hàng | `/admin/orders` |
| UC-15 Đăng ký bán hàng | `/seller/register` | UC-36 Kiểm duyệt review | `/admin/reviews` |
| | | UC-37 Thống kê, doanh thu | `/admin` |
| | | UC-38 Xác nhận hoàn tiền | `/admin/payments` |

Phần còn thiếu không phải chức năng nghiệp vụ, mà là lớp hoàn thiện: SEO cho các trang công khai, trang lỗi và 404 bằng tiếng Việt, và dọn mã chết. Đó là nội dung mục 2.

## 2. Những phần đã bổ sung

### 2.1 SEO cho trang công khai

[Doc 03](03_System_Architecture.md) mục 7 chọn Server Components cho `/`, `/products`, `/products/[slug]`, `/stores/[slug]` **với lý do SEO**, nhưng trước đây chỉ `/products` có `metadata`.

| File | Nội dung |
|---|---|
| `src/lib/site.ts` | `SITE_NAME`, `SITE_DESCRIPTION`, `siteUrl()`, `absoluteUrl()`, `metaDescription()` và danh sách đường dẫn riêng tư, dùng chung cho mọi metadata. |
| `src/app/layout.tsx` | `metadataBase` (cần cho URL tuyệt đối của canonical/Open Graph), `openGraph` mặc định (`siteName`, `locale: vi_VN`, `type: website`). |
| `src/app/(shop)/page.tsx` | Title riêng của trang chủ (không dùng template `%s \| Marketplace`), description, canonical, Open Graph. |
| `src/app/(shop)/products/[slug]/page.tsx` | `generateMetadata`: tên sản phẩm, description cắt từ mô tả, canonical, ảnh Open Graph; sản phẩm không tồn tại thì trả `noindex`. |
| `src/app/(shop)/stores/[slug]/page.tsx` | `generateMetadata` tương tự cho trang cửa hàng (logo làm ảnh Open Graph). |
| `src/app/robots.ts` | `robots.txt`: mở trang công khai, chặn `/account`, `/admin`, `/cart`, `/checkout`, `/login`, `/orders`, `/register`, `/seller`; trỏ tới sitemap. |
| `src/app/sitemap.ts` | `sitemap.xml`: trang chủ, listing, từng danh mục, 100 sản phẩm mới nhất và các store tương ứng. API lỗi thì chỉ trả route tĩnh, không làm hỏng trang. |
| `src/app/admin/layout.tsx`, `src/app/seller/layout.tsx`, `src/app/(auth)/layout.tsx` | `robots: noindex` cho khu vực cần đăng nhập. |
| `src/app/(auth)/login/page.tsx`, `.../register/page.tsx` | Tách phần client sang `components/auth/{login,register}-form.tsx` để page là Server Component và có `metadata` (trước đây cả hai trang đều hiện title mặc định "Marketplace"). |

Hai trang chi tiết dùng `cache()` của React để `generateMetadata` và phần render trang **chỉ gọi API một lần** cho mỗi request.

### 2.2 Trang lỗi và 404 bằng tiếng Việt (NFR-09)

Trước đây `notFound()` ở trang sản phẩm/cửa hàng rơi vào trang 404 mặc định của Next.js (tiếng Anh), và một lỗi render bất kỳ cũng vậy.

| File | Nội dung |
|---|---|
| `src/components/layout/route-not-found.tsx` | Giao diện 404 dùng chung, có lối ra `/products` và `/`. |
| `src/app/not-found.tsx` | 404 cho URL không khớp route nào. |
| `src/app/(shop)/not-found.tsx` | 404 trong khu vực mua sắm (có header/footer), nội dung riêng cho sản phẩm/cửa hàng không còn bán. |
| `src/components/layout/route-error.tsx` | Giao diện lỗi dùng chung: nút **Thử lại** (`reset()`), lối về trang chủ, hiện `error.digest` để đối chiếu log. Không hiển thị `error.message` vì có thể là tiếng Anh hoặc lộ chi tiết nội bộ. |
| `src/app/error.tsx`, `src/app/(shop)/error.tsx`, `src/app/seller/error.tsx`, `src/app/admin/error.tsx` | Error boundary cho từng khu vực, giữ nguyên layout của khu vực đó. |
| `src/app/global-error.tsx` | Lỗi ở chính root layout: tự render `<html>`/`<body>` kèm `globals.css`. |

### 2.3 Dọn mã và tối ưu ảnh

| Thay đổi | Lý do |
|---|---|
| Xóa `src/components/home/api-status.tsx` | Thẻ kiểm tra `GET /api/health` của T-07; trang chủ thật ở T-23 không còn dùng. |
| Chuyển `components/admin/notification-bell.tsx` → `components/notifications/notification-bell.tsx` | Chuông thông báo được dùng ở cả ba khu vực (header mua sắm, Seller Center, Admin), không chỉ Admin. |
| `SafeImage`: bỏ prop `sizes` không dùng, thêm `priority` | `sizes` không có tác dụng khi ảnh đặt `unoptimized`; `priority` cho ảnh chính trang chi tiết và 4 ảnh đầu trang chủ để trình duyệt preload ảnh LCP (NFR-02). |

### 2.4 Biến môi trường mới

`NEXT_PUBLIC_SITE_URL` (URL công khai của frontend) được thêm vào `apps/web/.env.example` và [doc 09](09_Deployment_Guide.md) mục 4 và 7. Vì là biến `NEXT_PUBLIC_`, giá trị được nhúng lúc build: **phải đặt trước khi build frontend**, nếu không `robots.txt` (sinh lúc build) sẽ trỏ sai domain.

## 3. Bốn điểm lệch giữa tài liệu và mã nguồn, cần nhóm quyết định

Cập nhật 20/12/2026: điểm 1 và 2 đã xong, doc 03 mục 7 được sửa theo mã nguồn. Điểm 3 và 4 giữ nguyên như đề xuất.

| # | [Doc 03](03_System_Architecture.md) mục 7 ghi | Thực tế | Đề xuất |
|---|---|---|---|
| 1 | "Bảo vệ route: `middleware.ts` kiểm tra sự tồn tại của cookie để chuyển hướng sớm" | Không có `middleware.ts`. Cookie `refreshToken` được backend đặt với `path=/api/auth` (xem `apps/api/src/modules/auth/refresh-cookie.ts`), nên trình duyệt **không gửi cookie đó** cho các request tới `/account`, `/orders`, `/seller`… của frontend. Middleware không có gì để đọc. Việc chặn route đang do client làm: `AccountShell`, `SellerShellLayout`, `AdminAuthProvider`, trang `/cart`, `/checkout` cùng chuyển hướng về `/login?redirect=…`; quyền thật vẫn do backend quyết định. | Giữ nguyên cách làm hiện tại (an toàn hơn vì cookie bị giới hạn path) và sửa doc 03 mục 7 cho khớp. Nếu vẫn muốn chuyển hướng sớm phía server thì phải mở rộng path của cookie, tức giảm mức an toàn — không nên làm trước khi nộp. |
| 2 | "Form: React Hook Form + Zod" | `package.json` của web không có hai thư viện này; toàn bộ form dùng `useState` + kiểm tra tay (ví dụ `SKU_REGEX`, giới hạn 8 ảnh, bắt buộc chọn địa chỉ) và đọc lỗi từ `ApiError` của backend. | Không chuyển đổi trong giai đoạn này: phải viết lại khoảng 20 form đã qua review, rủi ro hồi quy cao, trong khi phần kiểm tra bắt buộc đã do backend đảm nhiệm. Nhóm chọn một trong hai: sửa doc 03 mục 7, hoặc mở task riêng sau khi nộp. |
| 3 | NFR-02: "LCP < 2,5s" | `SafeImage` đặt `unoptimized`, nên bộ tối ưu ảnh của Next.js không hoạt động (không sinh `srcset`, không nén). | Bật tối ưu ảnh cần cài `sharp` vào `apps/web` và kiểm tra lại image Docker (T-08). Thay đổi này chạm vào hạ tầng nên để M1 quyết định; trong lúc chờ, `priority` ở mục 2.3 đã giúp preload ảnh LCP. |
| 4 | SEO cho trang công khai (doc 03 mục 7) | Slug sản phẩm/cửa hàng không tồn tại hiện **đúng giao diện 404 tiếng Việt** nhưng HTTP status vẫn là **200** (soft 404). Nguyên nhân: `next.config.ts` bật `cacheComponents`, dữ liệu sản phẩm được stream trong `Suspense`, nên status đã gửi xong trước khi biết sản phẩm có tồn tại. Đã thử hai cách sửa và cả hai đều không dùng được: gọi `notFound()` trong `generateMetadata` không đổi được status; `await` dữ liệu ngoài `Suspense` làm build lỗi (`uncached data during prerendering`), còn `export const dynamic = "force-dynamic"` bị Turbopack từ chối vì không tương thích `cacheComponents`. | Chấp nhận trong phạm vi đồ án: người dùng và crawler vẫn thấy trang 404 đúng nội dung. Muốn trả HTTP 404 thật thì phải tắt `cacheComponents` trong `next.config.ts` (quyết định của M1, ảnh hưởng toàn bộ chiến lược render). |

## 4. Cách kiểm tra

```bash
cd apps/web
npm ci
npm run lint && npm run typecheck && npm run build
NEXT_PUBLIC_SITE_URL=http://localhost:3000 npm start
```

| Kiểm tra | Kỳ vọng |
|---|---|
| `curl http://localhost:3000/robots.txt` | Mở `/`, chặn 8 đường dẫn riêng tư, có dòng `Sitemap:` |
| `curl http://localhost:3000/sitemap.xml` | Có trang chủ, listing; thêm danh mục, sản phẩm, store khi backend đang chạy |
| Mở `/trang-khong-ton-tai` | Trang 404 tiếng Việt, HTTP 404 |
| Mở `/products/slug-khong-ton-tai` | Giao diện 404 trong layout mua sắm (có header/footer); HTTP status là 200 — xem mục 3 ý 4 |
| Xem `<head>` của `/`, `/products/<slug>`, `/stores/<slug>` | Có `title`, `description`, `canonical`, `og:*` đúng nội dung |
| Xem `<head>` của `/login`, `/admin`, `/seller` | Có `robots: noindex` |
