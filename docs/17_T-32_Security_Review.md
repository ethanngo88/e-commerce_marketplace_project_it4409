# 17 – T-32: Báo cáo kiểm tra bảo mật

- **Ngày:** 14/12/2026
- **Phạm vi:** nhánh `test/T-29-T-33-phase-5` (tách từ `develop` sau khi merge PR #5), gồm `apps/api`, `apps/web`, lịch sử git và dependency.
- **Căn cứ:** checklist doc 08 mục 6 (15 mục).
- **Kết luận:** cả 15 mục đạt. Không còn lỗ hổng mức cao. Hai vấn đề tìm thấy trong lúc kiểm tra đã được sửa ngay (mục 14 và header bảo mật của frontend ở mục 15).

## 1. Kết quả theo checklist

Cột "Bằng chứng" chỉ tới test chạy trong CI. Với các mục không test tự động được, cột này ghi công cụ hoặc lệnh đã dùng.

| # | Mục | Kết quả | Bằng chứng |
|---|-----|---------|------------|
| 1 | Xác thực | Đạt | `test/app.e2e-spec.ts`: không token, token ký sai secret, token hết hạn đều trả 401. `core-flows` IT-19: token còn hạn của user bị khóa cũng trả 401 |
| 2 | Phân quyền theo role | Đạt | `core-flows` IT-02: Customer gọi `/api/seller/*`, `/api/admin/*` nhận 403. `notifications-admin`: mọi route admin chặn CUSTOMER và SELLER |
| 3 | IDOR giữa khách hàng | Đạt | `security` #3: địa chỉ, thông báo. `commerce-challenger`: giỏ hàng, đơn, thanh toán, review. Tất cả trả 404 và dữ liệu không đổi |
| 4 | IDOR giữa seller | Đạt | `core-flows` IT-05: sản phẩm, biến thể, ảnh, trạng thái, xóa. `commerce`: tồn kho, IT-15 đơn của seller khác |
| 5 | Mass assignment | Đạt | `security` #5: `roles`, `status` khi đăng ký hoặc sửa hồ sơ; `storeId`, `soldCount`, `ratingAvg` khi tạo sản phẩm. `commerce-challenger`: Cart, Orders, Seller Orders, Inventory, Reviews. Tất cả trả 400 `VALIDATION_ERROR` |
| 6 | Giá do client gửi | Đạt | `security` #6: `unitPrice`, `total` trong body bị từ chối; đơn hợp lệ luôn tính giá từ database |
| 7 | Injection | Đạt | `security` #7: `' OR 1=1 --` ở ô tìm kiếm, tham số sắp xếp và form đăng nhập không gây lỗi 500, không lộ dữ liệu. Tìm kiếm không dấu dùng `Prisma.sql` có tham số |
| 8 | XSS | Đạt | `security` #8: thẻ `<script>` được lưu nguyên văn và chỉ trả về dưới dạng chuỗi JSON. Frontend không dùng `dangerouslySetInnerHTML` hay `innerHTML` (đã grep toàn bộ `apps/web/src`), React tự escape. API có header CSP và `nosniff` của Helmet |
| 9 | Brute force | Đạt | `test/app.e2e-spec.ts`: lần đăng nhập thứ 11 trong một phút trả 429 |
| 10 | Upload | Đạt | `security` #10: file lớn hơn 5MB trả 400, lớn hơn 6MB bị Multer chặn với 413; file `.exe` đổi đuôi, SVG khai báo là PNG, file `image/svg+xml` đều trả 400. Ảnh được kiểm tra bằng magic bytes trước khi gửi Cloudinary |
| 11 | Callback thanh toán | Đạt | `commerce` IT-10: IPN sai chữ ký hoặc sai số tiền không đổi trạng thái. `commerce-challenger`: IPN lặp chỉ cập nhật một lần |
| 12 | Lộ thông tin | Đạt | `security` #12: quét đệ quy response của 18 endpoint có chứa user (auth, users, orders, seller orders, admin users/sellers/orders/payments, store, product); không có `passwordHash`, `tokenHash`. Lỗi 500 không trả stack trace (`http-exception.filter.spec.ts`) |
| 13 | Secret | Đạt | Quét `git log -p --all`: không có file `.env` nào từng được commit, không có khóa thật (chỉ có giá trị mẫu và mật khẩu dùng riêng trong test). `.gitignore` chặn `.env` và `.env.*`, chỉ cho phép `.env.example` |
| 14 | Dependency | Đạt sau khi sửa | Xem mục 2.1 |
| 15 | Header và CORS | Đạt sau khi sửa | API: header Helmet (`app.e2e-spec.ts`); CORS chỉ cho phép `CORS_ORIGIN`, không phản chiếu origin lạ, không dùng `*` (`security` #15). Frontend: xem mục 2.2 |

## 2. Vấn đề đã sửa

### 2.1 Dependency có lỗ hổng (mục 14)

Kết quả `npm audit --omit=dev` trước khi sửa:

| App | Gói | Mức | Đi vào qua | Cách sửa |
|-----|-----|-----|------------|----------|
| api | `cross-spawn` 7.0.6 | critical | `prisma` → `@prisma/dev` | `npm audit fix`, nâng lên 7.1.2, không có breaking change |
| api | `effect` 3.20.0 (ReDoS) | high | `prisma` → `@prisma/config` | `overrides` lên `effect@3.22.6`. Prisma 7.10.1 là bản 7.x mới nhất nhưng ghim cứng 3.20.0. Đã kiểm tra `prisma validate`, `generate`, `migrate`, `db seed` vẫn chạy |
| web | `cross-spawn` | critical | `shadcn` | `npm audit fix` |
| web | `minimatch` | moderate | `shadcn` → `ts-morph` | `npm audit fix` |

Sau khi sửa, cả hai app có 0 lỗ hổng trong dependency production. Riêng `apps/api` còn 22 lỗ hổng mức moderate trong devDependencies (công cụ build và test, không có trong image chạy thật); checklist không yêu cầu xử lý những lỗ hổng này.

Hai lỗ hổng của `effect` và `cross-spawn` trong api chỉ nằm ở Prisma CLI, chạy lúc migrate chứ không nằm trên đường xử lý request HTTP. Dù vậy chúng vẫn được sửa vì image production có cài `prisma`.

### 2.2 Frontend thiếu header bảo mật (mục 15)

Trước khi sửa, Next.js không gửi header nào, nên trang Admin có thể bị nhúng vào iframe của site khác để lừa bấm (clickjacking). `apps/web/next.config.ts` giờ gửi trên mọi trang:

| Header | Giá trị |
|--------|---------|
| `X-Frame-Options` | `DENY` |
| `Content-Security-Policy` | `frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |

Header `x-powered-by` cũng đã được tắt. E2E-01 kiểm tra `X-Frame-Options` trên trang chủ.

## 3. Rủi ro còn lại (chấp nhận, ghi nhận để theo dõi)

| Rủi ro | Mức | Lý do chấp nhận / hướng xử lý |
|--------|-----|-------------------------------|
| Frontend chưa có CSP đầy đủ (chỉ có `frame-ancestors`) | Thấp | Next.js cần nonce cho script inline; làm sai sẽ làm hỏng trang. Không có điểm chèn HTML nào (mục 8). Có thể bổ sung sau khi triển khai |
| Danh sách user bị khóa chỉ nằm trong bộ nhớ khi không có Redis | Thấp | Restart API thì access token cũ của user bị khóa dùng lại được tối đa 15 phút. Production có Redis nên không bị |
| Rate limit đếm theo IP | Thấp | Cả lớp dùng chung một mạng NAT khi demo có thể chạm giới hạn 100 request/phút. Nếu gặp, tăng `THROTTLE_LIMIT` cho buổi demo (doc 09 mục 3) |
| Các lỗi logic VNPay (review T-16..T-28, mục 1, 2, 3, 5) | Trung bình | Thuộc phần mở rộng thanh toán sau Phase 5 (quyết định ngày 13/12). Không phải lỗ hổng bảo mật: chữ ký và số tiền IPN vẫn được kiểm tra (mục 11) |

## 4. Cách chạy lại

```bash
cd apps/api
npm run test:e2e -- security core-flows   # mục 1–12, 15 (cần database marketplace_test)
npm audit --omit=dev                       # mục 14, làm tương tự ở apps/web
git log --all --pretty=format: --name-only | grep -E '(^|/)\.env' | grep -v example   # mục 13
```
