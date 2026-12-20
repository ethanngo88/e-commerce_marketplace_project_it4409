# 15 – T-21 & T-22 (Notification & Admin API): tổng kết triển khai

- **Phạm vi:** Hai module backend của **M1** trong Phase 4 theo [01 – Project Overview](01_Project_Overview.md) mục 7.2:
  - **T-21 – Notification API** (định nghĩa hợp đồng domain event dùng chung, 7 event listener cô lập lỗi và 4 endpoint thông báo).
  - **T-22 – Admin API** (đủ 16 endpoint quản trị Users, Sellers, Products, Reviews, Orders, Payments và thống kê toàn sàn có cache Redis 5 phút).
- **Nhánh & commit:**
  - `feature/T-21-T-22-notification-admin-api` (tách từ `feature/T-11-to-T-15-core-api` sau khi đồng bộ commit review `e4c9fbd`):
    - `749129a`: T-21 Notification API, hợp đồng `domain-events.ts`, 7 listener và bộ unit test.
    - `52406c2`: T-22 Admin API, cache Redis `admin:stats:overview`, unit test và bộ E2E `notifications-admin.e2e-spec.ts`.
    - Commit bổ sung tài liệu tổng kết này.
- **Thời gian thực hiện:** 29/11/2026.
- **Trạng thái:** đã hoàn thành mã nguồn, unit test (độ phủ service 93%–100%, vượt chuẩn NFR-11 ≥ 70%), E2E chế độ CI không `.env`, build sạch và kiểm chứng hồi quy live **37/37 kịch bản** trên PostgreSQL 16 + Redis 7 thật.

---

## 1. Hợp đồng Domain Event dùng chung (`apps/api/src/common/events/domain-events.ts`)

Định nghĩa tập trung tên event, kiểu payload TypeScript và enum `NotificationType` theo [doc 03](03_System_Architecture.md) mục 4 và [doc 05](05_API_Documentation.md) mục 13 để M1, M3 và M4 dùng chung:

| Hằng `DomainEvent` | Tên sự kiện | Module phát | Listener xử lý | `NotificationType` tạo ra |
|---|---|---|---|---|
| `SELLER_APPROVED` | `seller.approved` | Sellers (T-12) | Notifications | `SELLER_APPROVED` |
| `SELLER_REJECTED` | `seller.rejected` | Sellers (T-12) | Notifications | `SELLER_REJECTED` |
| `ORDER_CREATED` | `order.created` | Orders (M4 – T-18) | Notifications | `ORDER_NEW` (gửi cho từng Seller) |
| `SELLER_ORDER_STATUS_CHANGED` | `seller-order.status-changed` | Orders (M4 – T-18), Admin (T-22) | Notifications | `ORDER_STATUS_CHANGED` |
| `PAYMENT_SUCCEEDED` | `payment.succeeded` | Payments (M4 – T-19) | Orders, Notifications | `PAYMENT_SUCCEEDED` |
| `PAYMENT_FAILED` | `payment.failed` | Payments (M4 – T-19) | Orders, Notifications | `PAYMENT_FAILED` |
| `PAYMENT_EXPIRED` | `payment.expired` | Payments (M4 – T-19) | Orders, Notifications | `PAYMENT_FAILED` (`expired: true`) |

Bảng trên là lúc làm T-21. Danh sách hiện tại, gồm thông báo cho Admin và cho người bán khi khách hủy đơn, ở doc 03 mục 4 và doc 05 mục 13.

Hai event `review.*` đã bỏ ngày 20/12/2026 vì không có nơi nào lắng nghe: rating được tính lại ngay trong transaction ghi đánh giá.

```mermaid
flowchart LR
    S["Sellers (T-12)"] -. "seller.approved / rejected" .-> N["NotificationsListener (T-21)"]
    A["Admin (T-22)"] -. "seller-order.status-changed" .-> N
    O["Orders (T-18)"] -. "order.created / status-changed" .-> N
    P["Payments (T-19)"] -. "payment.succeeded / failed / expired" .-> N
    N --> DB[("PostgreSQL: notifications")]
```

---

## 2. T-21 – Notification API (`apps/api/src/modules/notifications/`)

### 2.1 Cấu trúc file

| File | Vai trò |
|---|---|
| `notifications.controller.ts` | 4 endpoint dưới `@Controller('notifications')` (mặc định yêu cầu JWT) |
| `notifications.service.ts` | Phân trang, đếm chưa đọc, đánh dấu đọc (kiểm tra ownership), `createSafe()` / `createManySafe()` |
| `notifications.listener.ts` | 7 handler `@OnEvent(...)` chuyển domain event thành thông báo tiếng Việt |
| `dto/query-notifications.dto.ts` | Parse `isRead` tường minh (`true`/`false`/`1`/`0`), giới hạn `page ≤ MAX_PAGE`, `limit ≤ 100` |
| `dto/notification-response.dto.ts` | DTO đầu ra Swagger (`NotificationDto`, `UnreadCountDto`, `MarkAllReadResponseDto`) |
| `notifications.module.ts` | Đăng ký controller/providers, export `NotificationsService` |
| `notifications.service.spec.ts`, `notifications.listener.spec.ts` | Unit test đạt **100% statements & lines** |

### 2.2 Danh sách endpoint (khớp [doc 05](05_API_Documentation.md) mục 13)

| Method | URL | Auth | Kết quả & quy tắc nghiệp vụ |
|---|---|---|---|
| `GET` | `/api/notifications` | JWT | `200` `Paginated<NotificationDto>` sắp xếp mới nhất trước (`createdAt DESC, id ASC`), lọc tùy chọn `isRead` |
| `GET` | `/api/notifications/unread-count` | JWT | `200` `{ count }` phục vụ frontend polling mỗi 30 giây |
| `PATCH` | `/api/notifications/read-all` | JWT | `200` `{ updated }` đánh dấu toàn bộ thông báo chưa đọc của user hiện tại |
| `PATCH` | `/api/notifications/:id/read` | JWT | `200` `NotificationDto`; `400 VALIDATION_ERROR` (sai UUID), `404 NOTIFICATION_NOT_FOUND` nếu không tồn tại hoặc thuộc user khác (chống IDOR); idempotent nếu đã đọc |

**Cô lập lỗi (doc 03 mục 6.13):** mọi listener ghi thông báo qua `createSafe()`/`createManySafe()`; nếu ghi DB lỗi chỉ ghi log `Logger.error` và không ném exception, bảo đảm không bao giờ làm hỏng giao dịch duyệt seller hay cập nhật đơn hàng.

---

## 3. T-22 – Admin API (`apps/api/src/modules/admin/`)

### 3.1 Cấu trúc file

Cập nhật 20/12/2026: `admin.service.ts` được chia thành `admin-accounts`, `admin-moderation`, `admin-orders`, `admin-payments` và `admin-stats`, mỗi file có unit test riêng. Endpoint không đổi.

| File | Vai trò |
|---|---|
| `admin.controller.ts` | 15 endpoint dưới `@Controller('admin')` khóa toàn bộ bằng `@Roles(Role.ADMIN)` (kết hợp cùng `PATCH /api/admin/sellers/:id/status` từ T-12 đủ 16/16 endpoint doc 05 mục 14) |
| `admin.service.ts` | Nghiệp vụ quản trị Users, Sellers, Products, Reviews, Orders, Payments và thống kê SQL + cache Redis |
| `dto/admin-query.dto.ts` | Validate toàn bộ bộ lọc query & phân trang (`MAX_PAGE = 10_000`, `limit ≤ 100`) |
| `dto/admin-action.dto.ts` | Validate body thao tác quản trị (khóa user, cấm/gỡ cấm SP, ẩn/hiện review, lý do hủy đơn, ghi chú hoàn tiền) |
| `dto/admin-response.dto.ts` | DTO đầu ra Swagger cho toàn bộ phản hồi Admin |
| `admin.module.ts` | Import `AuthModule` (dùng `TokenService.revokeAllForUser`), export `AdminService` |
| `admin.service.spec.ts` | Unit test service đạt **93.39% statements / 93.17% lines** |

### 3.2 Danh sách endpoint (khớp [doc 05](05_API_Documentation.md) mục 14)

| Nhóm | Method | URL | Quy tắc nghiệp vụ & lỗi chính |
|---|---|---|---|
| **14.1 Users** | `GET` | `/api/admin/users` | Lọc theo `q` (email/tên), `role`, `status`; không bao giờ trả `passwordHash` |
| | `GET` | `/api/admin/users/:id` | Chi tiết kèm `orderCount` và thông tin `seller`; `404 USER_NOT_FOUND` |
| | `PATCH` | `/api/admin/users/:id/status` | `ACTIVE` / `BANNED`; chặn tự khóa (`400 CANNOT_BAN_SELF`); khi `BANNED` gọi `TokenService.revokeAllForUser(id, tx)` trong cùng transaction |
| **14.2 Sellers** | `GET` | `/api/admin/sellers` | Danh sách hồ sơ seller kèm `store`, `user`; lọc `status`, `q` |
| | `GET` | `/api/admin/sellers/:id` | Chi tiết `{ seller, store, user }` kèm `productCount`; `404 SELLER_NOT_FOUND` |
| | `PATCH` | `/api/admin/sellers/:id/status` | *(đăng ký ở `SellersModule` T-12)* Duyệt/từ chối/tạm ngưng/mở lại, gán role `SELLER` & phát `seller.approved`/`seller.rejected` |
| **14.3 Products & Reviews** | `GET` | `/api/admin/products` | Toàn bộ sản phẩm chưa xóa mềm mọi trạng thái; lọc `q`, `status`, `storeId`, `categoryId` |
| | `PATCH` | `/api/admin/products/:id/status` | Chỉ cho phép `BANNED` (cấm) hoặc `HIDDEN` (gỡ cấm để Seller tự bật lại); `404 PRODUCT_NOT_FOUND` |
| | `GET` | `/api/admin/reviews` | Lọc theo `productId`, `isHidden` |
| | `PATCH` | `/api/admin/reviews/:id/visibility` | Cập nhật `isHidden` và tự tính lại `products.rating_avg`, `products.rating_count` từ các review `isHidden = false` trong cùng transaction; `404 REVIEW_NOT_FOUND` |
| **14.4 Orders & Payments** | `GET` | `/api/admin/orders` | Lọc theo `status`, `q` (mã đơn/email khách), `from`, `to` |
| | `GET` | `/api/admin/orders/:id` | Chi tiết đơn gồm `sellerOrders` (kèm `items`) và `payments`; `404 ORDER_NOT_FOUND` |
| | `POST` | `/api/admin/seller-orders/:id/cancel` | Hủy kiện `PENDING`/`CONFIRMED` (bắt buộc `reason`, trạng thái khác → `409 INVALID_STATUS_TRANSITION`); trong 1 transaction: hoàn tồn kho theo thứ tự `variantId` tăng dần chống deadlock, tính lại `orders.status`, chuyển payment `PAID → REFUND_PENDING` (hoặc COD `PENDING → CANCELLED`), sau commit phát `seller-order.status-changed` |
| | `POST` | `/api/admin/seller-orders/:id/complete` | Hoàn tất kiện `DELIVERED → COMPLETED` thay khách (`409 INVALID_STATUS_TRANSITION` nếu sai trạng thái); cộng `products.sold_count`, tính lại `orders.status`, đánh dấu COD `PAID` khi mọi kiện không hủy đã giao/hoàn tất, sau commit phát `seller-order.status-changed` |
| | `GET` | `/api/admin/payments` | Danh sách giao dịch thanh toán, lọc theo `status` |
| | `PATCH` | `/api/admin/payments/:id/refund` | Xác nhận hoàn tiền thủ công `REFUND_PENDING → REFUNDED` (trạng thái khác → `409 INVALID_STATUS_TRANSITION`, `404 PAYMENT_NOT_FOUND`), lưu `refundNote` & `refundedAt` vào `providerPayload` |
| **14.5 Stats** | `GET` | `/api/admin/stats/overview` | Trả `{ userCount, sellerCount, pendingSellerCount, productCount, orderCount, revenue }` (doanh thu chỉ tính `seller_orders.status = COMPLETED`); **cache Redis khóa `admin:stats:overview` TTL 300s (5 phút)**, fail-open khi Redis tắt |
| | `GET` | `/api/admin/stats/revenue` | Doanh thu & số đơn `COMPLETED` theo ngày (`YYYY-MM-DD`, giờ Việt Nam), tối đa **90 ngày** (`Prisma.sql` tham số hóa) |
| | `GET` | `/api/admin/stats/top-stores` | Top cửa hàng doanh thu cao nhất (mặc định 5, tối đa 50) từ đơn `COMPLETED` |

---

## 4. Kết quả kiểm thử toàn diện

### 4.1 Kiểm thử tự động & độ phủ (Backend `apps/api`)

| Hạng mục | Lệnh kiểm tra | Kết quả |
|---|---|---|
| Prisma Schema | `npx prisma validate` | ✅ Valid |
| Lint & Typecheck | `npm run lint:check && npm run typecheck` | ✅ Pass (0 lỗi, 0 cảnh báo) |
| Unit tests & Coverage | `npm run test:cov -- --maxWorkers=2` | ✅ **25/25 suites, 244/244 tests Pass** |
| Độ phủ module mới (NFR-11 ≥ 70%) | `notifications.service.ts` / `notifications.listener.ts` / `admin.service.ts` | ✅ **100%** / **100%** / **93.39%** |
| E2E (kể cả chế độ CI không `.env`) | `npm run test:e2e` | ✅ **5/5 suites, 56/56 tests Pass** (gồm `test/notifications-admin.e2e-spec.ts`) |
| Production Build | `npm run build` | ✅ Pass |

### 4.2 Kiểm thử hồi quy live trên PostgreSQL 16 + Redis 7 thật (37/37 pass)

- **12/12 kịch bản live mới cho T-21 & T-22:**
  - Chặn Customer & Seller (`403 FORBIDDEN`) trên toàn bộ `/api/admin/*`.
  - Event thật từ T-12: Admin từ chối → tự tạo `SELLER_REJECTED` kèm lý do; seller gửi lại & Admin duyệt → tự tạo `SELLER_APPROVED`; đánh dấu đọc 1 mục, chặn IDOR (`404 NOTIFICATION_NOT_FOUND`), đánh dấu đọc tất cả (`unread-count = 0`).
  - Users: chặn tự khóa (`400 CANNOT_BAN_SELF`), khóa user thu hồi ngay refresh token (`401`) & chặn đăng nhập (`403 ACCOUNT_BANNED`), mở khóa đăng nhập lại bình thường.
  - Products: cấm (`BANNED`) và gỡ cấm về `HIDDEN`.
  - Orders & Payments: hủy kiện `PENDING` (VNPay đã trả) → **hoàn tồn kho từ `10 → 12`**, đơn tổng → `CANCELLED`, payment `PAID → REFUND_PENDING`, phát thông báo `ORDER_STATUS_CHANGED`, xác nhận hoàn tiền `REFUND_PENDING → REFUNDED`; hoàn tất kiện `DELIVERED` (COD) → cộng `sold_count` (`+3`), đơn tổng → `COMPLETED`, thanh toán COD `PENDING → PAID`.
  - Reviews: ẩn đánh giá spam 1★ → PostgreSQL tự tính lại `products.rating_avg = 5.00`, `rating_count = 1`.
  - Stats & Redis thật: `GET /api/admin/stats/overview` lưu key `admin:stats:overview` trong Redis với **`TTL = 300s`**; SQL `revenue` & `top-stores` trả đúng doanh thu hoàn tất.
- **25/25 kịch bản hồi quy T-10 → T-15:** toàn bộ Health, Swagger, Auth/429, User/Address, Seller/IT-04, Category + Redis `TTL = 599s`, Public Product + IT-18 tìm kiếm không dấu & SQLi, Seller Product/IT-03/IT-05 đều pass 100%, dữ liệu thử nghiệm được dọn sạch hoàn toàn.

---

## 5. Ghi chú phối hợp cho M4 và M2

- **M4 (T-18 Orders, T-19 Payments, T-20 Reviews):** import trực tiếp `DomainEvent` và các interface payload từ `apps/api/src/common/events/domain-events.ts` để `EventEmitter2.emit(...)` sau khi commit transaction — thông báo T-21 sẽ tự động hoạt động không cần sửa thêm. Khi hoàn tất T-18/T-20, có thể đối chiếu lại logic hủy/hoàn tất kiện hàng trong `AdminService` để bảo đảm đồng nhất state machine (hoặc ủy quyền trực tiếp sang `OrdersService` nếu cần).
- **M2 (T-23 → T-27):** có thể tái sử dụng ngay 4 endpoint `/api/notifications/*` (polling 30s) trên header Customer và Seller Center, tương tự cách `NotificationBell` đã tích hợp ở **T-28** (xem [doc 16](16_T-28_Admin_Dashboard_UI_Implementation.md)).
