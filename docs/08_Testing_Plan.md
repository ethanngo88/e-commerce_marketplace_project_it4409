# 08 – Testing Plan

## 1. Mục tiêu

- Phát hiện lỗi sớm, ngay trong module, trước khi tích hợp.
- Bảo vệ các luồng liên quan đến tiền và tồn kho bằng test tự động.
- Đảm bảo kịch bản nghiệm thu MVP (doc 02 mục 5) chạy được sau mỗi lần merge vào `main`.

## 2. Chiến lược

```mermaid
flowchart TB
    E2E["E2E – Playwright<br/>5 kịch bản người dùng<br/>chậm, chạy trước khi merge main"]
    INT["Integration – Jest + Supertest + PostgreSQL thật<br/>API theo từng luồng nghiệp vụ<br/>chạy trên mỗi PR"]
    UNIT["Unit – Jest<br/>business logic trong service, mock Prisma<br/>nhanh, số lượng nhiều nhất"]
    E2E --> INT --> UNIT
```

| Cấp độ | Công cụ | Phạm vi | Ai viết | Khi chạy |
|--------|---------|---------|---------|----------|
| Unit | Jest | Một service, phụ thuộc được mock | Owner của module | Mỗi commit (local), mỗi PR (CI) |
| Integration | Jest + Supertest | HTTP → controller → service → database test | M4 (Commerce), M3 (Core) | Mỗi PR |
| E2E | Playwright | Trình duyệt → frontend → backend → database | M4, M2 hỗ trợ selector | PR vào `main`, trước demo |
| Thủ công | Checklist | Giao diện, responsive, trường hợp khó tự động hóa | Cả nhóm | Cuối mỗi milestone |

Mục tiêu coverage: tầng service ≥ 70%; riêng `orders`, `payments`, `inventory` ≥ 80%. Coverage là chỉ số tham khảo; điều quan trọng là các quy tắc nghiệp vụ ở mục 3 đều có test.

**Nhịp kiểm thử theo lịch 8 tuần** (doc 01 mục 6):

- Tuần 2–5: unit test nằm trong cùng Pull Request với chức năng.
- Từ tuần 5: integration test cho luồng tiền và tồn kho (IT-06 đến IT-11), ngay khi Order và Payment xong.
- Tuần 6–7: các integration test còn lại; E2E theo thứ tự E2E-01, 02, 05, rồi E2E-03, 04 khi Seller Center hoàn tất.

Nếu thiếu thời gian, giữ lại theo thứ tự ưu tiên: IT-06 đến IT-11, rồi IT-01 đến IT-05, rồi E2E-01, 02, 04.

## 3. Unit test

Đặt cạnh file nguồn: `orders.service.ts` → `orders.service.spec.ts`. Mock `PrismaService` bằng `jest-mock-extended`.

Đặt tên test theo mẫu: `should <kết quả> when <điều kiện>`.

### 3.1 Các trường hợp bắt buộc theo module

| Module | Trường hợp cần test |
|--------|---------------------|
| Auth | Đăng ký thành công thì mật khẩu được hash; email trùng bị từ chối; sai mật khẩu trả `INVALID_CREDENTIALS`; tài khoản BANNED không đăng nhập được; refresh xoay vòng token; dùng lại token đã thu hồi thì thu hồi tất cả; `RolesGuard` chặn sai role |
| Users | Địa chỉ đầu tiên tự thành mặc định; đặt mặc định mới thì bỏ mặc định cũ; không sửa được địa chỉ của người khác; vượt 10 địa chỉ bị từ chối; đổi mật khẩu sai mật khẩu cũ bị từ chối |
| Sellers | Đăng ký hai lần bị từ chối; duyệt thì gán role SELLER; chuyển trạng thái không hợp lệ bị từ chối; hồ sơ REJECTED sửa xong quay về PENDING |
| Categories | Không tạo được cấp 3; không xóa danh mục có con hoặc có sản phẩm |
| Products | Tạo sản phẩm kèm variant và tồn kho; SKU trùng bị từ chối; không gán được vào danh mục không phải lá; không ACTIVE khi thiếu ảnh; Seller không sửa được sản phẩm store khác; sản phẩm BANNED không tự mở lại được; `minPrice` được tính lại khi sửa variant |
| Search | Chỉ trả sản phẩm ACTIVE của seller APPROVED; lọc danh mục cha gồm danh mục con; lọc khoảng giá; từng kiểu sắp xếp; `limit` vượt 100 bị từ chối |
| Inventory | `decrease` thành công khi đủ hàng; ném `INSUFFICIENT_STOCK` khi thiếu; `increase` cộng đúng; Seller không sửa được kho của store khác |
| Cart | Thêm trùng variant thì cộng dồn; vượt tồn kho bị từ chối; không mua được hàng của chính mình; item ngừng bán có `available = false`; `subtotal` bỏ qua item không khả dụng |
| Orders | Giỏ 2 store tạo 2 seller order; tổng tiền tính đúng theo công thức doc 04; snapshot giá đúng; địa chỉ của người khác bị từ chối; mọi chuyển trạng thái hợp lệ và không hợp lệ trong bảng doc 04 mục 5.1; hủy đơn gọi hoàn kho; trạng thái order tổng được tính lại đúng |
| Payments | COD tạo payment PENDING và order PROCESSING; chữ ký VNPay sai bị từ chối; số tiền không khớp bị từ chối; IPN lặp không cập nhật lần hai; payment hết hạn thì hủy đơn; retry tạo payment mới |
| Reviews | Không review được item chưa giao; không review hai lần; không review item của người khác; không sửa sau 7 ngày; rating trung bình tính đúng và bỏ qua review bị ẩn |
| Notifications | Mỗi event tạo đúng thông báo cho đúng người; lỗi khi tạo thông báo không ném ra ngoài |
| Admin | Không tự khóa chính mình; khóa user thì thu hồi refresh token; doanh thu chỉ tính đơn COMPLETED |

### 3.2 Ví dụ

```ts
describe('InventoryService.decrease', () => {
  it('should throw INSUFFICIENT_STOCK when quantity is not enough', async () => {
    prisma.$executeRaw.mockResolvedValue(0); // không dòng nào được cập nhật

    await expect(service.decrease(prisma, 'variant-1', 5))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  });
});
```

## 4. Integration test

Đặt tại `apps/api/test/`. Chạy ứng dụng NestJS thật với database PostgreSQL riêng cho test (`marketplace_test`), gọi API bằng Supertest. Tạo app bằng `createNestApplication()` rồi gọi `configureApp(app)` trong `src/setup-app.ts`, để test chạy đúng cấu hình như server thật (xem `test/app.e2e-spec.ts`). Trước mỗi file test: xóa dữ liệu và seed dữ liệu tối thiểu qua các hàm factory (`createUser`, `createSellerWithStore`, `createProduct`).

Cổng thanh toán được thay bằng provider giả; riêng việc kiểm tra chữ ký VNPay được test bằng dữ liệu ký sẵn với secret test.

| ID | Kịch bản | Kiểm tra |
|----|----------|----------|
| IT-01 | Đăng ký → đăng nhập → gọi API cần đăng nhập → refresh → logout | Token hoạt động; sau logout refresh bị từ chối |
| IT-02 | Phân quyền | Customer gọi `/api/seller/*` và `/api/admin/*` nhận 403; không token nhận 401 |
| IT-03 | Luồng seller: đăng ký → Admin duyệt → tạo sản phẩm → đăng bán | Sản phẩm xuất hiện trong `GET /api/products` |
| IT-04 | Seller chưa duyệt gọi `POST /api/seller/products` | 403 `SELLER_NOT_APPROVED` |
| IT-05 | Seller A sửa sản phẩm của Seller B | 404; dữ liệu không đổi |
| IT-06 | Checkout COD với giỏ gồm 2 store | 1 order, 2 seller order; tồn kho giảm đúng; giỏ trống; order PROCESSING |
| IT-07 | Checkout khi một item thiếu hàng | 409; không có order nào được tạo; tồn kho của các item khác không đổi (rollback) |
| IT-08 | **Đồng thời:** tồn kho 1, gửi 5 request checkout song song | Đúng 1 request thành công, 4 request nhận 409; tồn kho cuối bằng 0 |
| IT-09 | Thanh toán VNPay thành công qua IPN | Payment PAID, order PROCESSING; gọi IPN lần hai không thay đổi gì |
| IT-10 | IPN sai chữ ký hoặc sai số tiền | Trạng thái không đổi |
| IT-11 | Payment hết hạn | Order CANCELLED; tồn kho được hoàn |
| IT-12 | Seller xác nhận đơn VNPay chưa thanh toán | 409 `ORDER_NOT_PAID` |
| IT-13 | Vòng đời đầy đủ: PENDING → CONFIRMED → SHIPPING → DELIVERED → COMPLETED | Thời điểm được ghi; order tổng COMPLETED; `soldCount` tăng |
| IT-14 | Customer hủy seller order PENDING | Tồn kho hoàn; seller order còn lại không bị ảnh hưởng |
| IT-15 | Seller A xem đơn | Không thấy seller order của Seller B trong cùng order |
| IT-16 | Customer A xem đơn của Customer B | 404 |
| IT-17 | Review sau khi DELIVERED | Thành công; `ratingAvg` và `ratingCount` của sản phẩm cập nhật; review lần hai nhận 409 |
| IT-18 | Tìm kiếm không dấu: tìm "ao thun" | Trả về sản phẩm "Áo thun"; tìm "ao" không trả về "Sách giao tiếp" |
| IT-19 | Admin khóa user | User đó đăng nhập và refresh đều bị từ chối |
| IT-20 | Thông báo | Seller nhận thông báo đơn mới; Customer nhận thông báo đổi trạng thái |

IT-08 là test quan trọng nhất của hệ thống vì nó kiểm chứng yêu cầu FR-INV-04.

## 5. End-to-end test

Đặt tại `e2e/`. Chạy trên môi trường Docker Compose với dữ liệu seed. Dùng `data-testid` cho các phần tử quan trọng để test không phụ thuộc vào CSS.

Tài khoản seed dùng cho test:

| Email | Role | Ghi chú |
|-------|------|---------|
| `admin@example.com` | ADMIN | |
| `seller1@example.com` | SELLER | Store có sẵn sản phẩm |
| `seller2@example.com` | SELLER | Store có sẵn sản phẩm |
| `customer@example.com` | CUSTOMER | Có sẵn một địa chỉ |

Mật khẩu của các tài khoản này chỉ dùng cho môi trường development và test, đặt trong biến môi trường của script seed.

| ID | Kịch bản | Các bước chính |
|----|----------|----------------|
| E2E-01 | Guest duyệt sản phẩm | Mở trang chủ → tìm kiếm → lọc theo danh mục và giá → mở chi tiết sản phẩm |
| E2E-02 | Đăng ký và mua hàng COD | Đăng ký → thêm địa chỉ → thêm 2 sản phẩm của 2 store vào giỏ → checkout COD → thấy đơn trong lịch sử với 2 phần đơn → hủy một kiện, số tiền phải trả giảm đúng phần đó, không có khoản hoàn tiền |
| E2E-03 | Trở thành người bán | Customer gửi hồ sơ → Admin đăng nhập và duyệt → Seller tạo sản phẩm kèm ảnh → sản phẩm tìm thấy được ở trang công khai |
| E2E-04 | Xử lý đơn và đánh giá | Seller mở đơn từ thông báo → xác nhận → giao → đã giao → Customer mở đơn từ thông báo, trang cuộn tới đúng kiện → xác nhận nhận hàng → viết review → review hiển thị ở trang sản phẩm |
| E2E-05 | Quản trị | Admin khóa một user → user đó không đăng nhập được; Admin cấm một sản phẩm → sản phẩm biến mất khỏi tìm kiếm |
| E2E-06 | Mã giảm giá | Admin tạo mã của sàn → khách áp mã của shop và tự nhập mã của sàn ở checkout → tổng tiền đã trừ giảm giá → đặt COD → chi tiết đơn hiện các khoản giảm |
| E2E-07 | Theo dõi và chat với shop | Khách theo dõi An Fashion → mở chat từ trang sản phẩm, tin đầu kèm thẻ sản phẩm → seller1 thấy tin chưa đọc trong hộp thư Seller Center và trả lời → khách nhận câu trả lời nhờ polling, không tải lại trang → khách bỏ theo dõi |
| E2E-08 | Bảo mật trên trình duyệt | Tên người dùng chứa `<img onerror>` hiện dạng chữ, không chạy; `?redirect=//evil.example` và `javascript:` đưa về trang chủ; CSP chặn script từ site khác; form ẩn trên site khác gửi tới `/api/auth/login` nhận 403, không có cookie |
| E2E-09 | Giao diện mobile | Khổ 360px: trang chủ, sản phẩm, tài khoản, đơn hàng, tin nhắn, giỏ hàng không cuộn ngang → khung thông báo nằm trọn trong màn hình → khách thêm vào giỏ, thanh toán COD bằng thanh dính dưới màn hình → seller1 thấy nút "Chi tiết" của đơn hàng ngay trong màn hình |

Thanh toán VNPay không đưa vào E2E tự động vì phụ thuộc trang bên ngoài; phần này được bao phủ bởi integration test (IT-09 đến IT-11) và kiểm thử thủ công.

## 6. Security testing

Kiểm tra thủ công theo checklist, thực hiện ở Phase 5 (task T-32).

| # | Hạng mục | Cách kiểm tra | Kết quả mong đợi |
|---|----------|---------------|------------------|
| 1 | Xác thực | Gọi API cần đăng nhập khi không có token, token sai, token hết hạn | 401 |
| 2 | Phân quyền theo role | Dùng token Customer gọi mọi endpoint `/api/seller/*`, `/api/admin/*` | 403 |
| 3 | IDOR | Dùng token user A truy cập đơn hàng, địa chỉ, cart item, thông báo, review của user B bằng cách đổi id | 404 |
| 4 | IDOR giữa các seller | Seller A sửa sản phẩm, tồn kho, đơn của Seller B | 404 |
| 5 | Mass assignment | Gửi thêm `roles`, `status`, `price`, `storeId` vào body đăng ký, sửa hồ sơ, tạo đơn | Field thừa bị loại bỏ (`whitelist: true`, `forbidNonWhitelisted: true`) |
| 6 | Giá do client gửi | Gửi `unitPrice` hoặc `total` trong body tạo đơn | Bị từ chối; giá luôn lấy từ database |
| 7 | Injection | Nhập `' OR 1=1 --` vào tìm kiếm và đăng nhập | Không lỗi 500, không lộ dữ liệu |
| 8 | XSS | Nhập `<script>alert(1)</script>` vào tên sản phẩm, review, tên store | Hiển thị dạng văn bản, không thực thi |
| 9 | Brute force | Đăng nhập sai liên tục | 429 sau ngưỡng cho phép |
| 10 | Upload | Tải lên file `.exe` đổi đuôi `.jpg`, file lớn hơn 5MB | Bị từ chối |
| 11 | Callback thanh toán | Gọi IPN với chữ ký sai, số tiền sai | Trạng thái không đổi |
| 12 | Lộ thông tin | Kiểm tra response của mọi endpoint trả `user` | Không có `passwordHash`; lỗi 500 không trả stack trace |
| 13 | Secret | Chạy `git log -p` tìm khóa; kiểm tra `.gitignore` | Không có secret trong lịch sử |
| 14 | Dependency | `npm audit --omit=dev` | Không có lỗ hổng mức high hoặc critical chưa xử lý |
| 15 | Header và CORS | Kiểm tra response header; gọi API từ origin lạ | Có header của Helmet; origin lạ bị chặn |
| 16 | CSRF | Gửi POST tới API (đăng nhập, refresh, sửa hồ sơ) từ trang web khác: `Origin` lạ, `Origin: null`, form HTML | 403 (`CROSS_SITE_REQUEST_REJECTED`) hoặc 415 với body dạng form; dữ liệu và cookie không đổi |

## 7. Kiểm thử thủ công

Thực hiện cuối mỗi milestone, mỗi thành viên kiểm tra phần của người khác.

- **Responsive:** 360px, 768px, 1280px cho mọi trang Customer.
- **Trình duyệt:** Chrome, Edge, Firefox.
- **Trạng thái giao diện:** loading, rỗng, lỗi mạng (tắt backend rồi thao tác).
- **Thanh toán VNPay sandbox** (cách làm ở doc 09 mục 4.1): thành công, hủy giữa chừng, để hết hạn, thanh toán lại, hoàn một phần và toàn phần.
- **Phiên đăng nhập:** để quá 15 phút rồi thao tác tiếp (kiểm tra tự refresh); đăng xuất ở tab này rồi thao tác ở tab khác.
- **Hai tab:** mở cùng một đơn ở hai tab, xử lý ở cả hai.

## 8. Môi trường và lệnh chạy

| Môi trường | Database | Mục đích |
|------------|----------|----------|
| Local | `marketplace_dev` | Phát triển |
| Test | `marketplace_test` | Integration test; bị xóa dữ liệu mỗi lần chạy |
| CI | Service PostgreSQL của GitHub Actions | Chạy tự động |
| E2E | Docker Compose + seed | Playwright |

Lệnh chạy trong thư mục `apps/api`:

```bash
npm test              # unit test
npm run test:cov      # unit test kèm coverage
npm run test:e2e      # integration test (cần database marketplace_test)
```

NestJS gọi loại test thứ ba là `test:e2e` và đặt file với đuôi `.e2e-spec.ts`. Script giữ tên gốc này, nhưng trong tài liệu đây là **integration test** (mục 4). Tên E2E chỉ dành cho Playwright (mục 5), chạy từ thư mục `e2e/` theo `e2e/README.md`:

```bash
THROTTLE_LIMIT=10000 AUTH_THROTTLE_LIMIT=1000 docker compose up -d --build
cd apps/api && npx prisma generate && npx prisma migrate deploy && npx prisma db seed && cd ../..
cd e2e && npm ci && npx playwright install chromium && npm test
```

Vị trí các bộ test theo mục 4 và mục 6:

| File | Nội dung |
|------|----------|
| `apps/api/test/commerce.e2e-spec.ts` | IT-06 → IT-17 (giỏ hàng, đặt hàng, thanh toán, vòng đời đơn, review) |
| `apps/api/test/commerce-challenger.e2e-spec.ts` | Các tình huống đồng thời, IDOR, mass assignment của luồng mua bán |
| `apps/api/test/core-flows.e2e-spec.ts` | IT-01 → IT-05, IT-18 → IT-20 (T-29) |
| `apps/api/test/vnpay-querydr.e2e-spec.ts` | Đối soát querydr với cổng VNPay giả có kiểm chữ ký: khách quay về trước IPN, trả tiền bằng link cũ, đơn quá hạn; querydr hỏng thì ghi nhận theo URL return đã ký, và không tin URL bị sửa, thất bại hay sai số tiền |
| `apps/api/test/vnpay-refund.e2e-spec.ts` | Hoàn tiền với cổng VNPay giả: hoàn một phần rồi hoàn tiếp khi hủy kiện khác, hoàn toàn phần, VNPay từ chối, chưa rõ kết quả (HTTP 500, mã 94/99, chữ ký giả) thì chặn hoàn tiếp, hủy thêm kiện lúc đang chờ VNPay, hai Admin bấm cùng lúc, khách trả trùng, phân quyền |
| `apps/api/test/vouchers.e2e-spec.ts` | Mã giảm giá: quyền quản lý, kiểm tra điều kiện, tính tiền, lượt dùng (kể cả hai đơn tranh lượt cuối), trả lượt khi hủy hoặc hết hạn thanh toán, doanh thu |
| `apps/api/src/modules/vouchers/voucher-pricing.spec.ts` | Unit test cách tính giảm giá và chia mã sàn theo tỷ lệ |
| `apps/api/test/admin-tools.e2e-spec.ts` | Công cụ Admin: nhật ký chỉ ghi thao tác thành công (kèm ID đối tượng, body, IP), lọc nhật ký; thông báo hệ thống tới đúng nhóm (bỏ qua tài khoản bị khóa và Admin), từ chối link ra ngoài; banner theo trạng thái, khung giờ và thứ tự, kiểm tra link, tải/thay/gỡ ảnh; CSV đơn hàng và doanh thu (BOM, header tải file, chống chèn công thức), giới hạn khoảng ngày, chặn role khác ADMIN |
| `apps/api/src/modules/audit/*.spec.ts`, `announcements/*.spec.ts`, `banners/*.spec.ts`, `admin/admin-reports.service.spec.ts`, `common/utils/csv.spec.ts` | Unit test làm sạch `details`, interceptor nhật ký, chọn người nhận thông báo, logic banner và ảnh, tạo file CSV |
| `apps/api/test/user-avatar.e2e-spec.ts` | Ảnh đại diện (Cloudinary giả): tải lên, đổi (xóa ảnh cũ), gỡ, file giả mạo/quá lớn/thiếu, cần đăng nhập, không đặt avatar bằng link ngoài, mỗi người một ảnh |
| `apps/api/test/follows-chat.e2e-spec.ts` | Theo dõi shop: gọi lại không lỗi, các bộ đếm, shop của chính mình, shop chưa duyệt hoặc bị đình chỉ, lọc sản phẩm theo shop đang theo dõi, thông báo sản phẩm mới chỉ gửi một lần. Chat: trao đổi hai chiều và số chưa đọc, polling `after`, phân trang tin cũ, 10 tin gửi cùng lúc có thời điểm khác nhau, thẻ sản phẩm/đơn hàng hợp lệ và không hợp lệ, kiểm tra nội dung, quyền riêng tư giữa khách, shop và Admin |
| `apps/api/test/security.e2e-spec.ts` | Checklist bảo mật mục 6 (T-32 và lần rà soát 18/12, gồm mục 16 CSRF), xem `docs/19_T-32_Security_Review.md` |
| `apps/api/src/common/guards/csrf.guard.spec.ts` | Unit test `CsrfGuard`: origin hợp lệ, site khác, subdomain, `Origin: null`, `Sec-Fetch-Site`, body dạng form/text |
| `e2e/tests/e2e-08-security.spec.ts` | E2E-08: XSS, CSP, open redirect và CSRF trên trình duyệt thật |
| `apps/api/test/authorization-matrix.e2e-spec.ts` | Đọc mọi route từ OpenAPI, gọi bằng khách, Customer, Seller: 401 khi chưa đăng nhập, 403 khi sai vai trò. Endpoint mới tự động được kiểm tra; endpoint công khai phải khai báo trong danh sách của file |
| `apps/api/src/common/pipes/safe-input.pipe.spec.ts` | Unit test chặn ký tự NUL, surrogate lẻ và JSON lồng sâu |
| `apps/api/src/common/logging/request-logger.spec.ts` | Unit test log theo request: không ghi query string và email, thay mã request lạ, mức log theo mã trạng thái |
| `e2e/tests/e2e-10-accessibility.spec.ts` | E2E-10: quét 22 trang bằng axe theo WCAG 2.2 AA, khổ máy tính và điện thoại |
| `apps/api/src/common/http/visitor-ip.spec.ts` | Unit test nhận IP của khách từ web: chỉ tin khi đúng khóa chung, luôn gỡ hai header |
| `apps/api/src/modules/auth/login-attempts.service.spec.ts` | Unit test giới hạn số lần sai mật khẩu theo email |
| `apps/api/src/common/utils/vn-day.spec.ts` | Unit test chia ngày theo giờ Việt Nam |
| `apps/api/src/scripts/seed-env.spec.ts` | Unit test từ chối mật khẩu mẫu khi database không nằm trên máy này |
| `perf/` | Kiểm thử tải và Lighthouse, chạy tay trên máy local ([perf/README.md](../perf/README.md)) |

CI chạy cả ba loại trên mỗi PR vào `develop` và `main`: job Backend (unit + integration) và job E2E (Playwright). Hai workflow riêng chạy hằng tuần, chạy tay, hoặc khi PR sửa file liên quan: `browsers.yml` (E2E trên Firefox, Edge) và `security.yml` (`npm audit`, OWASP ZAP).

Kết quả lần kiểm thử gần nhất: [20_Test_Report.md](20_Test_Report.md).

## 9. Quản lý lỗi

1. Người phát hiện tạo Issue theo mẫu Bug report (doc 07 mục 7), gắn nhãn mức độ.
2. M1 gán cho owner của module.
3. Owner viết test tái hiện lỗi trước, sau đó sửa, tạo PR `fix/*`.
4. Người báo lỗi xác nhận và đóng Issue.

| Mức | Định nghĩa | Thời hạn xử lý |
|-----|------------|----------------|
| P0 | Chặn luồng chính, sai tiền, sai tồn kho, lỗ hổng bảo mật | Trong ngày |
| P1 | Chức năng sai nhưng có cách tránh | Trong 3 ngày |
| P2 | Lỗi giao diện nhỏ | Trước khi phát hành, nếu kịp |

**Tiêu chí hoàn thành Phase 5:** mọi unit và integration test pass; 5 kịch bản E2E pass; checklist bảo mật không còn mục thất bại; không còn bug P0, P1 đang mở.
