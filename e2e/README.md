# E2E test (Playwright) – T-31

5 kịch bản trong doc 08 mục 5, chạy bằng trình duyệt Chromium trên stack Docker Compose đã seed.

| File | Kịch bản |
|------|----------|
| `tests/e2e-01-guest-browse.spec.ts` | E2E-01 Guest tìm kiếm, lọc danh mục và giá, mở chi tiết sản phẩm |
| `tests/e2e-02-register-cod.spec.ts` | E2E-02 Đăng ký, thêm địa chỉ, giỏ 2 store, checkout COD, hủy một kiện, xem lịch sử đơn |
| `tests/e2e-03-become-seller.spec.ts` | E2E-03 Gửi hồ sơ seller, Admin duyệt, tạo sản phẩm, upload ảnh, đăng bán |
| `tests/e2e-04-fulfil-review.spec.ts` | E2E-04 Seller xác nhận → giao → đã giao, khách nhận hàng và viết review |
| `tests/e2e-05-admin.spec.ts` | E2E-05 Admin khóa user (không đăng nhập được) và cấm sản phẩm (biến mất khỏi tìm kiếm) |
| `tests/e2e-06-voucher.spec.ts` | E2E-06 Admin tạo mã của sàn; khách áp mã shop (seed `BINHMINH5`) và mã sàn ở checkout, đặt COD, xem các khoản giảm trong đơn |
| `tests/e2e-07-follow-chat.spec.ts` | E2E-07 Khách theo dõi An Fashion, hỏi shop từ trang sản phẩm (kèm thẻ sản phẩm); seller1 trả lời trong Seller Center; khách nhận tin qua polling rồi bỏ theo dõi |
| `tests/e2e-08-security.spec.ts` | E2E-08 Tên chứa mã XSS hiện dạng chữ, CSP chặn script ngoài, `?redirect` không ra ngoài website, form trên site khác không đăng nhập được người xem (CSRF) |
| `tests/e2e-09-mobile.spec.ts` | E2E-09 Khổ 360px: các trang chính không cuộn ngang, khung thông báo không bị cắt, khách mua hàng bằng thanh dính dưới màn hình; người bán thấy nút thao tác mà không phải vuốt ngang bảng |
| `tests/e2e-10-accessibility.spec.ts` | E2E-10 Quét 22 trang bằng axe theo WCAG 2.2 AA ở khổ máy tính và điện thoại |

Mỗi lần chạy, test tạo tài khoản mới với email duy nhất, nên chạy lại nhiều lần trên cùng database vẫn được. E2E-05 cấm sản phẩm seed "Đèn ngủ gỗ để bàn", sau đó tự mở bán lại.

## Chạy ở máy local (WSL)

Cần Docker và Node.js như khi phát triển. Chạy từ thư mục gốc repo:

```bash
# 1. Dựng toàn bộ stack. Rate limit được nâng vì mọi request của trình duyệt test
#    đi qua cùng một IP; giá trị mặc định (100 và 10) vẫn dùng cho mọi môi trường khác.
THROTTLE_LIMIT=10000 AUTH_THROTTLE_LIMIT=1000 docker compose up -d --build

# 2. Tạo bảng và seed dữ liệu vào database của stack (marketplace_dev).
#    Cần `npm ci` trong apps/api trước; `prisma generate` sinh client mà seed dùng.
cd apps/api
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
cd ../..

# 3. Cài Playwright (lần đầu) và chạy test
cd e2e
npm ci
npx playwright install chromium
npm test
```

- Xem báo cáo HTML (ảnh chụp, video, trace của test lỗi): `npm run report`.
- Xem trình duyệt chạy: `npm run test:headed` (cần giao diện đồ họa, ví dụ WSLg).
- Chạy một kịch bản: `npx playwright test e2e-02`.

## Biến môi trường

Không có mật khẩu nào được ghi trong code. Test đọc theo thứ tự: biến môi trường của shell, rồi `e2e/.env` (chép từ `.env.example`), rồi các biến `SEED_*` trong `apps/api/.env`. Biến `SEED_*` phải trùng với giá trị đã dùng khi chạy `npx prisma db seed`; nếu đã có `apps/api/.env` thì thường không cần tạo `e2e/.env`.

| Biến | Mặc định | Ý nghĩa |
|------|----------|---------|
| `E2E_BASE_URL` | `http://localhost:3000` | Địa chỉ web |
| `E2E_API_URL` | `http://localhost:4000/api` | Địa chỉ API (dùng để chuẩn bị dữ liệu) |
| `SEED_ADMIN_EMAIL` | `admin@example.com` | Tài khoản admin của seed |
| `SEED_ADMIN_PASSWORD` | (bắt buộc) | |
| `SEED_USER_PASSWORD` | (bắt buộc) | Mật khẩu chung của seller1, seller2, customer@example.com |

## Tìm phần tử trên trang có stream

Trang chủ, danh sách sản phẩm, chi tiết sản phẩm và trang cửa hàng được server stream nội dung. Khi mở các trang này bằng `page.goto`, React đôi khi để lại một bản HTML cũ của nội dung trong `<div hidden id="S:n">` ở cuối `<body>`. Người dùng không thấy bản này, nhưng `page.getByTestId(...)` vẫn khớp cả nó nên báo lỗi strict mode. Lỗi này từng làm E2E-02 và E2E-07 hỏng ở CI. Vì vậy, tìm nội dung trang qua `mainContent(page)` trong `support/helpers.ts`, tức thẻ `<main>`. Phần tử ở header thì vẫn dùng `page`.

## Cloudinary và E2E-03

Bước upload ảnh của E2E-03 cần Cloudinary thật. Khi `CLOUDINARY_*` trong `apps/api/.env` còn trống, API trả 503 và test đánh dấu **skip** phần "upload ảnh → đăng bán → tìm thấy ở trang công khai", kèm lý do trong báo cáo. Phần gửi hồ sơ, Admin duyệt và tạo sản phẩm vẫn chạy. Điền 3 khóa Cloudinary rồi `docker compose up -d` lại để chạy đủ kịch bản.

## CI

Job `E2E (Playwright)` trong `.github/workflows/ci.yml` chạy trên mỗi PR. Job tự sinh `JWT_ACCESS_SECRET` và mật khẩu seed ngẫu nhiên cho từng lần chạy, nên không cần secret của repo. Khi test lỗi, báo cáo HTML được tải lên thành artifact `playwright-report`.
