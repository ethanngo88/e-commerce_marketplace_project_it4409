# 19 – T-32: Báo cáo kiểm tra bảo mật

- **Ngày:** 14/12/2026
- **Phạm vi:** nhánh `test/T-29-T-33-phase-5` (tách từ `develop` sau khi merge PR #5), gồm `apps/api`, `apps/web`, lịch sử git và dependency.
- **Căn cứ:** checklist doc 08 mục 6 (15 mục).
- **Kết luận:** cả 15 mục đạt. Không còn lỗ hổng mức cao. Hai vấn đề tìm thấy trong lúc kiểm tra đã được sửa ngay (mục 14 và header bảo mật của frontend ở mục 15).
- **Rà soát lại 18/12/2026:** tập trung vào XSS, CSRF và injection trên code mới (voucher, theo dõi shop, chat). Thêm mục 16 (CSRF) và CSP đầy đủ cho frontend; xem mục 5.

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
| CSP của frontend vẫn cho script inline (`'unsafe-inline'`) | Thấp | Đã có CSP đầy đủ từ 18/12 (mục 5.2), nhưng Next.js cần script inline; dùng nonce thì mọi trang phải render động. Script từ site khác vẫn bị chặn, và không có điểm chèn HTML nào (mục 8) |
| Danh sách user bị khóa chỉ nằm trong bộ nhớ khi không có Redis | Thấp | Restart API thì access token cũ của user bị khóa dùng lại được tối đa 15 phút. Production có Redis nên không bị |
| Rate limit đếm theo IP | Thấp | Cả lớp dùng chung một mạng NAT khi demo có thể chạm giới hạn 100 request/phút. Nếu gặp, tăng `THROTTLE_LIMIT` cho buổi demo (doc 09 mục 3) |
| Các lỗi logic VNPay (review T-16..T-28, mục 1, 2, 3, 5) | Trung bình | Thuộc phần mở rộng thanh toán sau Phase 5 (quyết định ngày 13/12). Không phải lỗ hổng bảo mật: chữ ký và số tiền IPN vẫn được kiểm tra (mục 11) |

## 4. Cách chạy lại

```bash
cd apps/api
npm run test:e2e -- security core-flows   # mục 1–12, 15, 16 (cần database marketplace_test)
npx jest csrf.guard                        # mục 16, unit test
npm audit --omit=dev                       # mục 14, làm tương tự ở apps/web
git log --all --pretty=format: --name-only | grep -E '(^|/)\.env' | grep -v example   # mục 13
cd ../../e2e && npx playwright test e2e-08 # XSS, CSP, open redirect, CSRF trên trình duyệt
```

## 5. Rà soát lại ngày 18/12/2026

Phạm vi: nhánh `main` sau PR #16 (thêm mã giảm giá, theo dõi shop, chat so với lần kiểm tra trước).

### 5.1 Kết quả kiểm tra

| Nhóm | Đã kiểm tra | Kết quả |
|------|-------------|---------|
| SQL injection | Mọi `$queryRaw`, `$executeRaw`, `Prisma.raw`, `Prisma.join` trong `apps/api/src` | Đạt. Không có `$queryRawUnsafe`/`$executeRawUnsafe`. Giá trị người dùng luôn đi qua tham số của tagged template; `Prisma.raw` chỉ nhận tên cột cố định; `ORDER BY` lấy từ danh sách cố định theo `sort` đã validate |
| Injection khác | Object thay cho chuỗi (`{"$ne": null}`), key `__proto__`/`constructor` trong JSON, SQL trong path param, tham số query lặp lại | Đạt. Object bị `ValidationPipe` trả 400; `__proto__` và `constructor` bị class-transformer bỏ qua, prototype dùng chung không đổi; path param sai định dạng UUID trả 400. Không có `child_process`, đọc file theo tên người dùng gửi hay `fetch` tới URL người dùng gửi (SSRF); `fetch` duy nhất gọi URL VNPay cố định |
| XSS | `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `href`/`window.location` lấy từ dữ liệu | Đạt. Không có HTML thô. `?redirect` qua `getSafeRedirect`; `paymentUrl` do API tạo. Thiếu CSP đầy đủ ở frontend, đã bổ sung (5.2) |
| CSRF | Cookie, route `@Public()` nhận POST, bộ parse body | **Thiếu**, đã bổ sung (5.2). Chỉ có `sameSite=lax`: không chặn được trang trên subdomain khác cùng domain, và NestJS mặc định parse cả body dạng form nên một form ẩn trên site khác gửi được `POST /api/auth/login` (login CSRF: đăng nhập nạn nhân vào tài khoản của kẻ tấn công) |
| Xác thực | JWT, so sánh chữ ký VNPay, dò email qua thời gian phản hồi | Đạt. JWT chỉ nhận `HS256`; chữ ký VNPay so bằng `timingSafeEqual`; đăng nhập email không tồn tại vẫn chạy bcrypt với hash giả |
| Lộ thông tin | Swagger | Đạt. `/api/docs` chỉ bật khi `NODE_ENV` khác `production` |
| Dependency | `npm audit --omit=dev` ở `apps/api`, `apps/web` | Đạt, 0 lỗ hổng |

### 5.2 Đã bổ sung

**API – `CsrfGuard`** (`apps/api/src/common/guards/csrf.guard.ts`), guard toàn cục chạy trước rate limit:

| Request ghi dữ liệu (POST, PUT, PATCH, DELETE) | Kết quả |
|---|---|
| `Origin` là frontend (`CORS_ORIGIN`) hoặc chính API (Swagger) | Cho qua |
| `Origin` khác, kể cả subdomain hay cổng khác; `Origin: null` (iframe sandbox) | 403 `CROSS_SITE_REQUEST_REJECTED` |
| Không có `Origin` nhưng `Sec-Fetch-Site: cross-site` | 403 |
| Không có cả hai (server, curl, test) | Cho qua: không phải trình duyệt nên không mang cookie của ai |
| Body `application/x-www-form-urlencoded` hoặc `text/plain` | 415 `UNSUPPORTED_MEDIA_TYPE` |

GET, HEAD, OPTIONS không bị kiểm tra: không đổi dữ liệu, và CORS đã chặn site khác đọc kết quả.

**Frontend – CSP đầy đủ** (`apps/web/next.config.ts`), thay cho `frame-ancestors 'none'`:

| Directive | Giá trị | Chặn được |
|---|---|---|
| `script-src` | `'self' 'unsafe-inline'` (bản dev thêm `'unsafe-eval'`) | Nạp script từ site khác |
| `connect-src` | `'self'` và origin của `NEXT_PUBLIC_API_URL` | Gửi dữ liệu đánh cắp ra ngoài bằng `fetch` |
| `img-src` | `'self' data: blob:`, Cloudinary, Unsplash, placehold.co | Ảnh từ nguồn lạ (dùng để gửi dữ liệu qua URL) |
| `object-src`, `base-uri`, `form-action`, `frame-ancestors` | `'none'`, `'self'`, `'self'`, `'none'` | Plugin, đổi `<base>`, form gửi ra ngoài, clickjacking |

Thêm `Cross-Origin-Opener-Policy: same-origin` và `Strict-Transport-Security` (chỉ bản production; trình duyệt bỏ qua khi chạy HTTP).

### 5.3 Kiểm thử

| Test | Nội dung |
|---|---|
| `csrf.guard.spec.ts` (17 test) | Mọi nhánh của guard |
| `security.e2e-spec.ts` #7 | Object thay chuỗi, `__proto__`/`constructor`, SQL trong path param, query lặp |
| `security.e2e-spec.ts` #16 | Cookie refresh token bị gửi từ site khác, `Origin: null`, `Sec-Fetch-Site`: 403 và token không bị xoay vòng; login bằng form: 403 khi từ site khác, 415 khi body dạng form/text dù đúng origin; sửa hồ sơ, xóa địa chỉ từ site khác dù có token: 403 và dữ liệu không đổi; frontend thật vẫn ghi được |
| E2E-08 (Playwright) | Trên Chromium: tên chứa `<img onerror>` hiện dạng chữ, `?redirect=//evil.example` và `javascript:` về trang chủ, CSP chặn script ngoài, form ẩn trên site khác gửi tới `/api/auth/login` nhận 403 và không có cookie |

Ngoài ra đã chạy lại toàn bộ Playwright (E2E-01 → E2E-08) trên bản build production của frontend: CSP không chặn nhầm ảnh, đăng nhập, giỏ hàng, đặt đơn, Seller Center hay trang Admin.

## 6. Kiểm thử xâm nhập ngày 19–20/12/2026

Phạm vi: nhánh `feature/quality-testing` (gồm hoàn tiền VNPay của PR #26). Ứng dụng chạy bản build production trên máy local với database riêng. Không quét Supabase, VNPay hay bất kỳ hệ thống nào khác.

### 6.1 Kết quả

| Hoạt động | Công cụ | Kết quả |
|-----------|---------|---------|
| Lỗ hổng thư viện | `npm audit` | Dependency production của `api` và `web`: 0. Dev dependency của `api`: 22 mức moderate, không có trong image chạy thật |
| Bí mật trong mã nguồn | detect-secrets, quét toàn bộ lịch sử git | Không có khóa thật. Các chỗ bị báo là giá trị mẫu, khóa giả của test và tên hằng số |
| Phân tích tĩnh | njsscan trên mã đã biên dịch | 6 cảnh báo, đều là báo nhầm sau khi đọc code. Đã thử với một file cố ý có lỗi: công cụ bắt đủ 3 lỗi |
| Ma trận phân quyền | Script đọc OpenAPI | 134 endpoint với 4 vai, 410 request: không endpoint nào mở sai. Đã chuyển thành test chạy trong CI (`authorization-matrix.e2e-spec.ts`) |
| Dò lỗi API tự động | Schemathesis | 19.336 request sinh từ OpenAPI bằng 3 vai: không có lỗi 500 |
| SQL injection | sqlmap (level 3, risk 2), 9 điểm nhập | Không tham số nào chèn được |
| Quét ứng dụng web và API | Wapiti, 196 URL | Web: 1 cảnh báo đã biết (CSP cho phép `unsafe-inline`, mục 3). API: không có |
| Quét OWASP ZAP | Workflow `security.yml` trên GitHub Actions, quét bản production qua HTTPS | Báo cáo ở phần Summary và artifact `zap-report` của mỗi lần chạy |
| Tấn công theo kịch bản | Script riêng | 13 kịch bản: JWT `alg=none`, sửa role, khóa yếu; dữ liệu bất thường; đo thời gian để dò email; dùng lại refresh token; tranh mua; tranh mã giảm giá. Phát hiện 2 lỗi ở mục 6.2, đã sửa, chạy lại đạt 13/13 |
| Cấu hình production | curl qua Caddy, HTTPS | Swagger tắt (404); cookie `HttpOnly; Secure; SameSite=Lax`; đủ HSTS, CSP, chống iframe; sai mật khẩu lần thứ 11 bị chặn dù client tự đổi `X-Forwarded-For` |

### 6.2 Lỗi tìm thấy và đã sửa

| Mã | Lỗi | Mức | Cách sửa |
|----|-----|-----|----------|
| BUG-001 | Một ký tự NUL (`%00` trên URL, `\u0000` trong JSON) hoặc surrogate lẻ làm 9 endpoint trả 500 (13 trường hợp thử), trong đó có tìm kiếm, chi tiết sản phẩm và đăng ký là endpoint công khai. Không lộ dữ liệu, nhưng ai cũng làm đầy được log lỗi | Trung bình | `SafeInputPipe` chạy trước `ValidationPipe`, trả 400 |
| BUG-002 | JSON lồng 20.000 cấp (40 KB, dưới giới hạn 100 KB) làm class-transformer tràn stack, trả 500 | Trung bình | Cùng pipe: tối đa 10 cấp, duyệt bằng vòng lặp |
| BUG-003 | Mọi trang render trên server bị tính chung một IP khi rate limit. Một người mở 100 trang sản phẩm trong một phút là mọi khách khác thấy trang lỗi | Cao | Web gửi IP của khách cho API (`visitorHeaders()`), API tin khi `TRUST_PROXY_HOPS=1` |

### 6.3 Rủi ro còn lại

Ngoài các mục ở phần 3:

| Rủi ro | Mức | Hướng xử lý |
|--------|-----|-------------|
| Chưa có xác minh email và quên mật khẩu (FR-AUTH-07, giai đoạn mở rộng) | Trung bình | Cần dịch vụ gửi email |
| Sau khi đổi mật khẩu, access token cũ còn dùng được tối đa 15 phút (refresh token bị thu hồi ngay) | Thấp | Thêm phiên bản token vào payload nếu cần thu hồi tức thì |
| Rate limit và số lần sai mật khẩu đếm trong bộ nhớ của từng tiến trình | Thấp | Chuyển sang Redis khi chạy nhiều bản API |
| Người khác cố tình nhập sai 10 lần thì chủ tài khoản phải chờ tối đa 15 phút mới đăng nhập được | Thấp | Chấp nhận: phiên đang mở không bị ảnh hưởng |

### 6.4 Bổ sung ngày 20/12/2026, trước khi đưa lên Internet

| Mã | Vấn đề | Mức | Cách sửa |
|----|--------|-----|----------|
| BUG-020 | Dò mật khẩu từ nhiều IP không bị chặn, chỉ giới hạn 10 lần/phút/IP | Trung bình | `LoginAttemptsService`: sai 10 lần trong 15 phút với một email thì email đó phải chờ, email không tồn tại cũng bị đếm |
| BUG-021 | Seed nhận mật khẩu mẫu trong `.env.example` (file công khai) cho cả database dùng chung như Supabase, kể cả tài khoản Admin | Cao | Seed từ chối mật khẩu mẫu khi `NODE_ENV=production` hoặc database không nằm trên máy này; thêm lệnh đổi mật khẩu các tài khoản đã tạo (doc 09 mục 5.3) |

Khi web và API là hai dịch vụ công khai riêng (Render), API chỉ tin IP của khách do web chuyển tới khi request kèm đúng `PROXY_SHARED_SECRET`. Hai header `X-Visitor-IP` và `X-Proxy-Secret` luôn bị gỡ: khách gửi thẳng tới web thì web bỏ, gửi thẳng tới API thì API bỏ (`visitor-ip.ts`, có unit test và integration test).
