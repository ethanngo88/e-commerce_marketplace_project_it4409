# 18. Rà soát và bổ sung Backend

Tài liệu này ghi lại đợt rà soát toàn bộ `apps/api` theo doc 01–09, các lỗ hổng
nghiệp vụ đã bổ sung và kết quả kiểm thử. Doc 03/04/05 đã được cập nhật theo
hành vi mới trong cùng lần thay đổi này.

## 1. Phạm vi đã rà soát

| Hạng mục | Kết quả |
| --- | --- |
| 90 endpoint trong doc 05 | Đủ, không thiếu route nào |
| Guard, role, mã lỗi | Khớp doc 05 mục 9 |
| Schema Prisma so với doc 04 | Khớp, không cần migration mới |
| Trừ/hoàn kho, trạng thái đơn nhiều seller | Khớp doc 03 mục 6.9 |
| NFR: helmet, CORS, throttler, Swagger, health | Đã có trong `setup-app.ts` / `app.module.ts` |
| Luồng thanh toán VNPay | **Thiếu 5 điểm, đã bổ sung ở mục 2** |
| Unit test | **Thiếu test cho store và thống kê của Seller, đã bổ sung** |

Backend không thiếu endpoint; những gì thiếu đều là hành vi ở các nhánh ngoại lệ
của luồng tiền — chỗ dễ làm khách mất tiền hoặc bị trừ tiền hai lần.

## 2. Các điểm đã bổ sung

### 2.1 IPN trùng phải trả `RspCode 00` (doc 03 mục 6.10)

Trước đây IPN lần hai cho một giao dịch đã PAID trả `02 Order already confirmed`.
Theo đặc tả VNPay, `02` nghĩa là đơn đã được xác nhận trước đó và bị tính là lỗi
đối soát; doc 03 cũng ghi "payment đã PAID thì trả thành công". Nay mọi IPN trùng
của một giao dịch thành công đều trả `00`, kể cả khi VNPay gửi nhiều IPN song song.

### 2.2 IPN thành công đến muộn: không được bỏ tiền của khách

Khi IPN thành công đến sau khi lần thanh toán đó đã đóng (EXPIRED vì quá 15 phút,
FAILED vì cổng báo lỗi, hoặc đơn đã bị hủy), code cũ trả `02` và **không ghi gì**:
tiền đã bị trừ thật nhưng hệ thống coi như không có. Nay `resolveLateIpn()` quyết
định theo bảng sau, luôn lưu `providerTxnId`, `providerPayload`, `paidAt`:

| Trạng thái payment | Trạng thái đơn | Kết quả |
| --- | --- | --- |
| PAID / REFUND_PENDING / REFUNDED | bất kỳ | `00`, không ghi thêm (idempotent) |
| EXPIRED / FAILED / CANCELLED | còn `PENDING_PAYMENT`, chưa có giao dịch nào thành công | → **PAID**, phát `payment.succeeded` |
| EXPIRED / FAILED / CANCELLED | đã hủy, hoặc đã trả tiền bằng lần khác | → **REFUND_PENDING**, phát `payment.failed` |
| bất kỳ | VNPay báo thất bại | `02`, không ghi gì |

Khi ghi nhận PAID muộn, các payment `PENDING` còn sót của đơn (do khách bấm
"Thanh toán lại") bị đóng sang FAILED để khách không bị trừ tiền hai lần.

### 2.3 Listener lỗi không được làm kẹt đơn

Listener cập nhật đơn chạy sau khi transaction commit. Nếu nó lỗi và lỗi đó ném
ra ngoài, IPN trả `99`, VNPay gửi lại, nhưng lần sau payment không còn PENDING
nên đơn kẹt ở `PENDING_PAYMENT` vĩnh viễn. Nay:

- `emitSafely()` chỉ log lỗi của listener, không ảnh hưởng kết quả IPN.
- `reconcilePaidOrders()` chạy mỗi phút, phát lại `payment.succeeded` cho đơn đã
  có payment PAID quá 1 phút mà vẫn còn `PENDING_PAYMENT`.
- Job hết hạn phát lại `payment.expired` cho payment đã EXPIRED mà đơn chưa hủy.

Mốc ân hạn 1 phút (`STUCK_ORDER_GRACE_MS`) để phân biệt "listener lỗi" với "IPN
song song vừa xử lý xong", tránh gửi trùng thông báo cho khách.

### 2.4 Seller và Admin không được hủy đơn online chưa thanh toán

`PATCH /api/seller/orders/:id/status` chặn mọi chuyển trạng thái khi đơn còn
`PENDING_PAYMENT`, nhưng nhánh `CANCELLED` lại đi trước lớp chặn đó: seller có thể
hủy kiện hàng và hoàn kho trong khi khách đang thanh toán ở cổng VNPay, rồi tiền
về và đơn đã mất hàng. `POST /api/admin/seller-orders/:id/cancel` cũng vậy. Cả hai
nay trả `409 ORDER_NOT_PAID`; chỉ khách hủy hoặc job hết hạn mới đóng được đơn này.

### 2.5 Admin thấy đúng số tiền cần hoàn

`GET /api/admin/payments` và `GET /api/admin/orders/:id` trả thêm
`refundableAmount` = tổng tiền các kiện hàng đã hủy (tối đa bằng `amount`). Trước
đây Admin chỉ thấy tổng tiền đơn nên khi đơn hai seller hủy một kiện thì dễ hoàn
tiền thừa. Trang `/admin/payments` hiển thị dòng "Cần hoàn …" khi số này nhỏ hơn
tổng tiền. Không thêm cột trong database: hoàn tiền ở MVP là thủ công (doc 04 mục
5.3) và mỗi đơn chỉ có một khoản tiền đã trả.

### 2.6 Thông báo cho khách khi khoản tiền chờ hoàn

Event `payment.failed` có thêm cờ `refundPending`. Trước đây mọi thông báo
`PAYMENT_FAILED` đều kết thúc bằng "Bạn có thể thử thanh toán lại trước khi hết
hạn" — sai với trường hợp ở mục 2.2, nơi đơn đã kết thúc và tiền sẽ được hoàn.
Nay thông báo đó có tiêu đề và nội dung riêng về việc hoàn tiền.

### 2.7 Hai điểm nhỏ khác

- `GET /api/payments/vnpay/ipn` được nâng giới hạn rate limit lên 1.000 req/phút:
  mọi IPN đến từ cùng IP của VNPay nên mức 100 req/phút toàn ứng dụng có thể trả
  `429` sai định dạng `{ RspCode, Message }`. Endpoint vẫn được bảo vệ bằng chữ ký.
- `VnpayProvider` bắt buộc `VNPAY_RETURN_URL` ở production (trước chỉ bắt buộc
  `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`), vì giá trị mặc định trỏ về localhost.

## 3. Kiểm thử

| Loại | Lệnh | Kết quả |
| --- | --- | --- |
| Unit | `npm test` (apps/api) | 32 suite, 362 test — pass |
| E2E (PostgreSQL thật) | `npm run test:e2e` | 7 suite, 82 test — pass |
| Lint | `npm run lint:check` | pass |
| Typecheck | `npm run typecheck` (api + web) | pass |
| Build | `npm run build` (api + web) | pass |
| Coverage service | `npm run test:cov` | mọi service ≥ 70% statement (T-30) |

Test mới bổ sung:

- `payments.service.spec.ts`: toàn bộ bảng quyết định ở mục 2.2, IPN song song
  không phát trùng event, listener lỗi vẫn trả `00`, `reconcilePaidOrders()`,
  job hết hạn tự chữa, production thiếu cấu hình VNPay thì không khởi động.
- `orders.service.spec.ts`, `admin.service.spec.ts`: hai lớp chặn ở mục 2.4 và
  `refundableAmount` khi hủy một phần đơn.
- `sellers.service.spec.ts`: `updateMyStore`, `uploadStoreLogo`, `getStatsOverview`,
  `getDailyRevenue`, `getTopProducts` (trước đây chưa có test nào, function
  coverage 59%).
- `notifications.listener.spec.ts`: thông báo khi khoản tiền chờ hoàn.
- `commerce.e2e-spec.ts`, `commerce-challenger.e2e-spec.ts`: seller hủy đơn chưa
  thanh toán, IPN đến muộn khi đơn còn hạn và khi đơn đã hủy, 5 IPN song song chỉ
  sinh một thông báo, retry song song với IPN không để lại payment PENDING sót.

E2E cần một PostgreSQL rỗng tên `marketplace_test`:

```bash
docker run -d --name mp-test-pg -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=marketplace_test -p 55432:5432 postgres:16-alpine
cd apps/api
DATABASE_URL="postgresql://postgres:postgres@localhost:55432/marketplace_test" npx prisma migrate deploy
DATABASE_URL="postgresql://postgres:postgres@localhost:55432/marketplace_test" npm run test:e2e
```

## 4. Điểm còn lại, có chủ ý

- **Hoàn tiền vẫn thủ công.** Hệ thống chỉ đánh dấu `REFUND_PENDING` và hiển thị
  số tiền cần hoàn; không gọi API hoàn tiền của VNPay. Đúng phạm vi MVP ở doc 04
  mục 5.3. Khi làm tự động thì thêm provider method `refund()` và một bảng
  `refunds` riêng cho đơn nhiều seller.
- **`reconcilePaidOrders()` và job hết hạn dùng `setInterval` trong tiến trình
  API.** Chạy nhiều instance thì mỗi instance đều quét, nhưng mọi thao tác đều
  khóa đơn bằng `SELECT … FOR UPDATE` và `updateMany` có điều kiện trạng thái nên
  không ghi trùng. Khi scale ngang thật thì chuyển sang một worker riêng.
