# 05 – API Documentation

Đây là **API contract** giữa frontend và backend. Mọi thay đổi phải được cập nhật vào tài liệu này trong cùng Pull Request. Khi code đã chạy, Swagger tự sinh tại `/api/docs` là nguồn tham chiếu chi tiết từng field.

## 1. Quy ước chung

### 1.1 Cơ bản

| Hạng mục | Quy ước |
|----------|---------|
| Base URL | `http://localhost:4000/api` (development) |
| Định dạng | JSON, UTF-8; field dùng `camelCase` |
| Xác thực | Header `Authorization: Bearer <accessToken>` |
| Thời gian | ISO 8601 UTC, ví dụ `2026-11-10T08:30:00.000Z` |
| Tiền | Số nguyên, đơn vị VND |
| ID | UUID dạng chuỗi |
| Tài nguyên | Danh từ số nhiều, `kebab-case` |

### 1.2 Phân vùng URL

URL thể hiện góc nhìn của người gọi, giúp phân quyền rõ ràng và tránh trùng lặp endpoint:

| Tiền tố | Ai gọi | Ví dụ |
|---------|--------|-------|
| `/api/...` | Công khai hoặc Customer | `/api/products`, `/api/cart`, `/api/orders` |
| `/api/seller/...` | Seller, chỉ thấy dữ liệu của store mình | `/api/seller/products`, `/api/seller/orders` |
| `/api/admin/...` | Admin | `/api/admin/users` |

### 1.3 Ký hiệu cột Auth

| Ký hiệu | Ý nghĩa |
|---------|---------|
| Public | Không cần token |
| User | Đã đăng nhập, role bất kỳ |
| Customer | Role CUSTOMER |
| Seller | Role SELLER và hồ sơ seller ở trạng thái APPROVED |
| Admin | Role ADMIN |

### 1.4 Response thành công

```json
{
  "success": true,
  "data": { }
}
```

Danh sách có phân trang:

```json
{
  "success": true,
  "data": [ ],
  "meta": { "page": 1, "limit": 20, "total": 135, "totalPages": 7 }
}
```

Tham số phân trang chung: `page` (mặc định 1, tối đa 10.000), `limit` (mặc định 20, tối đa 100).

### 1.5 Response lỗi

```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Sản phẩm không đủ số lượng trong kho",
    "details": [ { "variantId": "…", "requested": 3, "available": 1 } ]
  }
}
```

- `code`: hằng số để frontend xử lý theo logic.
- `message`: tiếng Việt, hiển thị được cho người dùng.
- `details`: tùy chọn; với lỗi validate là danh sách `{ field, message }`.
- Mọi response, kể cả lỗi, có header `X-Request-Id`; kèm mã này khi báo lỗi để tìm được log (doc 09 mục 7.1).
- Chuỗi chứa ký tự NUL hoặc JSON lồng quá 10 cấp bị từ chối với `VALIDATION_ERROR`.

### 1.6 HTTP status codes

| Code | Khi nào dùng |
|------|--------------|
| 200 | GET, PATCH, PUT thành công; POST là hành động không tạo tài nguyên |
| 201 | POST tạo tài nguyên thành công |
| 204 | DELETE thành công, không có body |
| 400 | Dữ liệu sai định dạng hoặc vi phạm quy tắc đơn giản |
| 401 | Thiếu token, token sai hoặc hết hạn |
| 403 | Đã đăng nhập nhưng không có quyền |
| 404 | Không tìm thấy tài nguyên, hoặc tài nguyên không thuộc về người gọi |
| 409 | Xung đột với trạng thái hiện tại (trùng, hết hàng, chuyển trạng thái sai) |
| 413 | Body gửi lên vượt giới hạn kích thước |
| 415 | Body không phải JSON (hoặc multipart khi tải ảnh) |
| 422 | Không dùng; lỗi validate trả 400 |
| 429 | Vượt rate limit |
| 500 | Lỗi không lường trước |
| 503 | Hệ thống tạm thời không phục vụ được, ví dụ mất kết nối database |

Lỗi chung áp dụng cho mọi endpoint, không lặp lại trong các bảng bên dưới:

| HTTP | code | Trường hợp |
|------|------|------------|
| 400 | `VALIDATION_ERROR` | Body, query hoặc param không hợp lệ |
| 401 | `UNAUTHORIZED` | Endpoint cần đăng nhập nhưng thiếu token hoặc token không hợp lệ |
| 403 | `FORBIDDEN` | Sai role |
| 403 | `CROSS_SITE_REQUEST_REJECTED` | Request ghi dữ liệu (POST, PUT, PATCH, DELETE) gửi từ trang web khác: header `Origin` không phải frontend (`CORS_ORIGIN`) hay chính API, hoặc `Sec-Fetch-Site: cross-site`. Chống CSRF, xem doc 03 mục 8 |
| 403 | `SELLER_NOT_APPROVED` | Gọi `/api/seller/*` khi seller chưa APPROVED |
| 404 | `NOT_FOUND` | Đường dẫn không tồn tại. Tài nguyên cụ thể dùng mã riêng của module, ví dụ `PRODUCT_NOT_FOUND` |
| 409 | `CONFLICT` | Xung đột chung, khi module chưa có mã riêng |
| 413 | `PAYLOAD_TOO_LARGE` | Body vượt giới hạn kích thước (JSON tối đa 100 kB) |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Request ghi dữ liệu có body `application/x-www-form-urlencoded` hoặc `text/plain` (kiểu mà form HTML của site khác gửi được) |
| 4xx khác | `BAD_REQUEST` | Các lỗi phía client còn lại, ví dụ sai `Content-Type` |
| 429 | `TOO_MANY_REQUESTS` | Vượt rate limit |
| 500 | `INTERNAL_ERROR` | Lỗi server |
| 503 | `SERVICE_UNAVAILABLE` | Mất kết nối database (`GET /api/health`) |

Với các lỗi chung trên, `message` là câu tiếng Việt cố định do exception filter đặt; message gốc của exception có sẵn trong NestJS (thường bằng tiếng Anh) không được trả ra. Lỗi nghiệp vụ ném bằng `AppException` với mã ở mục 15 để giữ message riêng. Lỗi 5xx luôn trả message chung, chi tiết chỉ ghi vào log.

Khi tài nguyên tồn tại nhưng thuộc về người khác, API trả **404** thay vì 403 để không tiết lộ sự tồn tại của nó.

## 2. Health

| Method | URL | Mục đích | Auth | Response |
|--------|-----|----------|------|----------|
| GET | `/api/health` | Kiểm tra server và kết nối DB | Public | 200 `{ status: "ok", db: "up" }`; 503 `SERVICE_UNAVAILABLE` kèm `details: { db: "down" }` khi không kết nối được database |

Endpoint này không bị rate limit. Healthcheck của Docker và dịch vụ uptime chỉ đọc mã HTTP, nên khi database lỗi phải trả 503 chứ không trả 200.

## 3. Authentication

| Method | URL | Mục đích | Auth | Request body | Thành công | Lỗi riêng |
|--------|-----|----------|------|--------------|------------|-----------|
| POST | `/api/auth/register` | Đăng ký tài khoản Customer | Public | `email`, `password`, `fullName` | 201 `{ user, accessToken }` + cookie refresh | 409 `EMAIL_ALREADY_EXISTS` |
| POST | `/api/auth/login` | Đăng nhập | Public | `email`, `password` | 200 `{ user, accessToken }` + cookie refresh | 401 `INVALID_CREDENTIALS`; 403 `ACCOUNT_BANNED` |
| POST | `/api/auth/refresh` | Lấy access token mới, xoay refresh token | Cookie `refreshToken` | – | 200 `{ accessToken }` + cookie mới | 401 `INVALID_REFRESH_TOKEN` |
| POST | `/api/auth/logout` | Thu hồi refresh token, xóa cookie | User | – | 204 | – |
| GET | `/api/auth/me` | Thông tin người đang đăng nhập | User | – | 200 `{ user }` | – |

Đối tượng `user`:

```json
{
  "id": "0b8f…",
  "email": "an@example.com",
  "fullName": "Nguyễn Văn An",
  "phone": null,
  "avatarUrl": null,
  "roles": ["CUSTOMER"],
  "sellerStatus": null
}
```

Ví dụ đăng nhập:

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "an@example.com", "password": "matkhau123" }
```

```http
HTTP/1.1 200 OK
Set-Cookie: refreshToken=…; HttpOnly; Path=/api/auth; SameSite=Lax; Max-Age=604800

{ "success": true, "data": { "user": { … }, "accessToken": "eyJhbGciOi…" } }
```

Validation: `email` đúng định dạng, tự chuyển chữ thường; `password` 8–72 ký tự, có ít nhất một chữ và một số; `fullName` 2–100 ký tự. Thông báo lỗi đăng nhập không phân biệt "sai email" và "sai mật khẩu".

Các quy tắc khác:

- **Mặc định cần đăng nhập.** Mọi endpoint của API đều cần access token, trừ endpoint ghi Auth là Public. Thiếu, sai hoặc hết hạn token trả 401 `UNAUTHORIZED`; frontend khi đó gọi `/api/auth/refresh` rồi thử lại.
- **Rate limit:** `register` và `login` tối đa 10 request mỗi phút trên một IP, vượt thì trả 429 `TOO_MANY_REQUESTS`.
- **Giới hạn theo tài khoản:** sai mật khẩu 10 lần trong 15 phút với cùng một email thì `login` trả 429 `TOO_MANY_REQUESTS` kèm số phút phải chờ, kể cả khi lần thử tiếp theo đúng mật khẩu. Email không tồn tại cũng bị đếm như vậy, nên không dùng cách này để dò email được. Đăng nhập đúng thì xóa bộ đếm.
- **Cookie `refreshToken`:** `HttpOnly`, `SameSite=Lax`, `Path=/api/auth`, `Secure` ở production, hết hạn sau `REFRESH_TOKEN_EXPIRES_DAYS` ngày. Frontend gọi API với `credentials: "include"` để trình duyệt gửi kèm cookie.
- **Refresh token chỉ dùng được một lần.** Gửi lại một token đã bị thu hồi (đã dùng để refresh hoặc đã logout) bị coi là token bị lộ: mọi phiên của tài khoản đó bị thu hồi. Ngoại lệ: trong 30 giây sau khi token được xoay, gửi lại nó nhận được đúng token kế tiếp, để nhiều tab refresh cùng lúc không bị đăng xuất. Tài khoản BANNED cũng không refresh được. Mọi lần refresh thất bại trả 401 `INVALID_REFRESH_TOKEN` và xóa cookie.
- **Role trong access token** là role tại lúc cấp token. Khi role thay đổi, ví dụ seller vừa được duyệt, frontend gọi refresh để nhận token có role mới. `GET /api/auth/me` luôn trả role hiện tại trong database.

## 4. User Management

| Method | URL | Mục đích | Auth | Request body | Thành công | Lỗi riêng |
|--------|-----|----------|------|--------------|------------|-----------|
| GET | `/api/users/me` | Xem hồ sơ | User | – | 200 `user` | – |
| PATCH | `/api/users/me` | Sửa hồ sơ | User | `fullName?`, `phone?` | 200 `user` | – |
| POST | `/api/users/me/avatar` | Tải ảnh đại diện | User | `multipart/form-data`, field `file` (JPEG/PNG/WebP, ≤ 5MB) | 200 `user` với `avatarUrl` mới | 400 `INVALID_FILE`; 503 `SERVICE_UNAVAILABLE` (chưa cấu hình Cloudinary) |
| DELETE | `/api/users/me/avatar` | Gỡ ảnh đại diện | User | – | 200 `user`, `avatarUrl = null` | – |
| PATCH | `/api/users/me/password` | Đổi mật khẩu | User | `currentPassword`, `newPassword` | 204; thu hồi mọi phiên khác, phiên hiện tại nhận cookie `refreshToken` mới | 400 `WRONG_PASSWORD` |
| GET | `/api/users/me/addresses` | Danh sách địa chỉ | User | – | 200 `Address[]` | – |
| POST | `/api/users/me/addresses` | Thêm địa chỉ | User | `recipientName`, `phone`, `province`, `district`, `ward`, `street`, `isDefault?` | 201 `Address` | 400 `ADDRESS_LIMIT_REACHED` |
| PATCH | `/api/users/me/addresses/:id` | Sửa địa chỉ | User | Các field như trên, đều tùy chọn | 200 `Address` | 404 `ADDRESS_NOT_FOUND` |
| DELETE | `/api/users/me/addresses/:id` | Xóa địa chỉ | User | – | 204 | 404 `ADDRESS_NOT_FOUND` |

Validation: `phone` là số điện thoại Việt Nam (10 chữ số, bắt đầu bằng 0).

Ảnh đại diện: API kiểm tra cả MIME lẫn magic bytes của file, rồi tải lên Cloudinary thư mục `marketplace/avatars`, cắt vuông 400x400 (`crop: fill`, `gravity: auto`). Đổi hoặc gỡ ảnh thì ảnh cũ bị xóa khỏi Cloudinary kèm xóa cache CDN. Giới hạn 10 lần tải mỗi phút. `PATCH /api/users/me` không nhận `avatarUrl`, nên không đặt được avatar bằng link ngoài.

## 5. Seller Management

### 5.1 Đăng ký và hồ sơ

| Method | URL | Mục đích | Auth | Request body | Thành công | Lỗi riêng |
|--------|-----|----------|------|--------------|------------|-----------|
| POST | `/api/sellers/register` | Gửi hồ sơ bán hàng | Customer | `businessName`, `phone`, `taxCode?`, `storeName`, `storeDescription?` | 201 `{ seller, store }`, trạng thái PENDING | 409 `SELLER_ALREADY_REGISTERED` |
| GET | `/api/sellers/me` | Xem hồ sơ và trạng thái duyệt | User | – | 200 `{ seller, store }` | 404 `SELLER_NOT_FOUND` |
| PATCH | `/api/sellers/me` | Sửa hồ sơ; nếu đang REJECTED thì chuyển về PENDING | User | Các field như đăng ký, tùy chọn | 200 `{ seller, store }` | 409 `INVALID_SELLER_STATUS` (đang SUSPENDED) |

### 5.2 Store

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/stores/:slug` | Trang store công khai | Public | – | 200 `Store` kèm `productCount`, `followerCount` | 404 `STORE_NOT_FOUND` |
| PATCH | `/api/seller/store` | Sửa tên, mô tả | Seller | `name?`, `description?` | 200 `Store` | – |
| POST | `/api/seller/store/logo` | Upload logo | Seller | `multipart/form-data`, field `file` | 200 `{ logoUrl }` | 400 `INVALID_FILE` |

Sản phẩm của store lấy qua `GET /api/products?storeSlug=…`. Theo dõi store và chat với store: mục 16 và 17.

### 5.3 Thống kê của Seller

| Method | URL | Mục đích | Auth | Query | Thành công |
|--------|-----|----------|------|-------|------------|
| GET | `/api/seller/stats/overview` | Tổng quan doanh thu | Seller | `from?`, `to?` (ngày, mặc định 30 ngày gần nhất) | 200 `{ revenue, orderCount, pendingOrderCount, productCount, lowStockCount, followerCount }` (`followerCount` là số hiện tại, không theo khoảng ngày) |
| GET | `/api/seller/stats/revenue` | Doanh thu theo ngày | Seller | `from`, `to` (tối đa 90 ngày) | 200 `[{ date, revenue, orderCount }]` |
| GET | `/api/seller/stats/top-products` | Sản phẩm bán chạy | Seller | `from?`, `to?`, `limit?` (mặc định 5) | 200 `[{ productId, name, quantitySold, revenue }]` |

Doanh thu chỉ tính seller order ở trạng thái COMPLETED. Doanh thu của một seller order là `total + platformDiscount`: phần giảm từ mã của sàn do sàn chịu và trả lại cho shop.

### 5.4 Mã giảm giá của shop

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/seller/vouchers` | Mã của store mình | Seller | Query: `q?` (mã, tên), `state?`, `page`, `limit` | 200 `Voucher[]` + `meta` | – |
| POST | `/api/seller/vouchers` | Tạo mã | Seller | `VoucherInput` (dưới đây) | 201 `Voucher` | 400 `VALIDATION_ERROR`; 409 `VOUCHER_CODE_TAKEN` |
| PATCH | `/api/seller/vouchers/:id` | Sửa mã, bật/tắt (`isActive`); không đổi được `code` | Seller | Các field của `VoucherInput` trừ `code`, tùy chọn | 200 `Voucher` | 400 `VALIDATION_ERROR` (ví dụ `usageLimit` nhỏ hơn số lượt đã dùng); 404 `VOUCHER_NOT_FOUND` |
| DELETE | `/api/seller/vouchers/:id` | Xóa mã chưa được dùng lần nào | Seller | – | 204 | 404 `VOUCHER_NOT_FOUND`; 409 `VOUCHER_IN_USE` (đã dùng thì chỉ tắt được) |

`VoucherInput`: `code` (4–20 ký tự A–Z, 0–9; chữ thường được đổi sang chữ hoa), `name`, `discountType` (`FIXED_AMOUNT`, `PERCENTAGE` hoặc `FREE_SHIPPING`), `discountValue` (số tiền từ 1.000đ, hoặc phần trăm 1–100; bỏ qua với `FREE_SHIPPING`), `maxDiscount?` (mức giảm tối đa, chỉ cho `PERCENTAGE` và `FREE_SHIPPING`), `minOrderValue?` (mặc định 0), `usageLimit?` (`null` = không giới hạn), `perUserLimit?` (mặc định 1, tối đa 100), `startsAt`, `endsAt` (ISO 8601), `isActive?` (mặc định `true`).

`Voucher` gồm các field trên cùng `id`, `scope` (`SHOP` hoặc `PLATFORM`), `store`, `usedCount`, `createdAt`, `updatedAt` và `state` tính lúc đọc: `UPCOMING` (chưa tới `startsAt`), `ONGOING`, `USED_UP` (hết lượt), `EXPIRED` (quá `endsAt`), `DISABLED` (`isActive = false`). Query `state` lọc theo đúng giá trị này. Seller chỉ thấy và sửa mã của store mình; id của store khác trả 404.

## 6. Category Management

| Method | URL | Mục đích | Auth | Request body | Thành công | Lỗi riêng |
|--------|-----|----------|------|--------------|------------|-----------|
| GET | `/api/categories` | Cây danh mục đang bật | Public | – | 200 `Category[]` (mỗi phần tử có `children`) | – |
| GET | `/api/categories/:slug` | Chi tiết một danh mục | Public | – | 200 `Category` | 404 `CATEGORY_NOT_FOUND` |
| GET | `/api/admin/categories` | Toàn bộ danh mục, kể cả đang tắt | Admin | – | 200 `Category[]` | – |
| POST | `/api/admin/categories` | Tạo danh mục | Admin | `name`, `parentId?`, `sortOrder?` | 201 `Category` | 400 `CATEGORY_DEPTH_EXCEEDED`; 404 `CATEGORY_NOT_FOUND` (parent) |
| PATCH | `/api/admin/categories/:id` | Sửa, bật/tắt | Admin | `name?`, `sortOrder?`, `isActive?` | 200 `Category` | 404 `CATEGORY_NOT_FOUND` |
| DELETE | `/api/admin/categories/:id` | Xóa danh mục | Admin | – | 204 | 409 `CATEGORY_HAS_CHILDREN`, `CATEGORY_HAS_PRODUCTS` |

## 7. Product Management và Search

### 7.1 Công khai

| Method | URL | Mục đích | Auth | Thành công | Lỗi riêng |
|--------|-----|----------|------|------------|-----------|
| GET | `/api/products` | Tìm kiếm, lọc, liệt kê sản phẩm | Public | 200 `ProductSummary[]` + `meta` | – |
| GET | `/api/products/:slug` | Chi tiết sản phẩm | Public | 200 `ProductDetail` | 404 `PRODUCT_NOT_FOUND` |

Query của `GET /api/products`:

| Tham số | Kiểu | Mô tả |
|---------|------|-------|
| `q` | string, ≤ 100 ký tự | Từ khóa tìm trên tên, không phân biệt hoa thường và dấu |
| `categorySlug` | string | Lọc theo danh mục, bao gồm danh mục con |
| `storeSlug` | string | Lọc theo store |
| `minPrice`, `maxPrice` | int, 0–2.000.000.000 | Khoảng giá, so với `minPrice` của sản phẩm |
| `minRating` | 1–5 | Rating trung bình tối thiểu |
| `inStock` | boolean | Chỉ lấy sản phẩm còn hàng |
| `sort` | enum | `newest` (mặc định), `price_asc`, `price_desc`, `best_selling`, `rating` |
| `page`, `limit` | int | Phân trang |

`ProductSummary`:

```json
{
  "id": "…", "name": "Áo thun cotton", "slug": "ao-thun-cotton-x8k2",
  "thumbnailUrl": "https://res.cloudinary.com/…",
  "minPrice": 150000, "ratingAvg": 4.6, "ratingCount": 23, "soldCount": 120,
  "store": { "id": "…", "name": "Shop An", "slug": "shop-an" }
}
```

`ProductDetail` gồm các field trên và thêm:

```json
{
  "description": "…",
  "category": { "id": "…", "name": "Áo nam", "slug": "ao-nam" },
  "images": [ { "id": "…", "url": "…", "sortOrder": 0 } ],
  "variants": [
    { "id": "…", "sku": "AT-DO-L", "name": "Đỏ / L",
      "attributes": { "Màu": "Đỏ", "Size": "L" }, "price": 150000, "stock": 12 }
  ]
}
```

### 7.2 Seller

| Method | URL | Mục đích | Auth | Request body | Thành công | Lỗi riêng |
|--------|-----|----------|------|--------------|------------|-----------|
| GET | `/api/seller/products` | Sản phẩm của store, mọi trạng thái | Seller | Query: `q?`, `status?`, `page`, `limit` | 200 danh sách + `meta` | – |
| GET | `/api/seller/products/:id` | Chi tiết để chỉnh sửa | Seller | – | 200 `ProductDetail` kèm `status` | 404 `PRODUCT_NOT_FOUND` |
| POST | `/api/seller/products` | Tạo sản phẩm (DRAFT) | Seller | `name`, `description`, `categoryId`, `variants[]` (mỗi phần tử: `sku`, `name`, `attributes?`, `price`, `stock`) | 201 `ProductDetail` | 400 `CATEGORY_NOT_LEAF`; 404 `CATEGORY_NOT_FOUND`; 409 `DUPLICATE_SKU` |
| PATCH | `/api/seller/products/:id` | Sửa thông tin chung | Seller | `name?`, `description?`, `categoryId?` | 200 `ProductDetail` | 404 `PRODUCT_NOT_FOUND`; 403 `PRODUCT_BANNED` |
| PATCH | `/api/seller/products/:id/status` | Đổi trạng thái | Seller | `status`: `DRAFT`, `ACTIVE` hoặc `HIDDEN` | 200 `{ id, status }` | 400 `PRODUCT_NOT_PUBLISHABLE`; 403 `PRODUCT_BANNED` |
| DELETE | `/api/seller/products/:id` | Xóa mềm | Seller | – | 204 | 404 `PRODUCT_NOT_FOUND` |
| POST | `/api/seller/products/:id/variants` | Thêm variant | Seller | `sku`, `name`, `attributes?`, `price`, `stock` | 201 `Variant` | 409 `DUPLICATE_SKU` |
| PATCH | `/api/seller/products/:id/variants/:variantId` | Sửa variant (giá, tên, bật/tắt) | Seller | `sku?`, `name?`, `attributes?`, `price?`, `isActive?` | 200 `Variant` | 404 `VARIANT_NOT_FOUND`; 409 `DUPLICATE_SKU`; 400 `LAST_ACTIVE_VARIANT` |
| DELETE | `/api/seller/products/:id/variants/:variantId` | Xóa variant chưa từng được bán | Seller | – | 204 | 409 `VARIANT_HAS_ORDERS`; 400 `LAST_ACTIVE_VARIANT` |
| POST | `/api/seller/products/:id/images` | Upload ảnh | Seller | `multipart/form-data`, field `files` (tối đa 8 ảnh/sản phẩm) | 201 `Image[]` | 400 `INVALID_FILE`, `IMAGE_LIMIT_REACHED` |
| PATCH | `/api/seller/products/:id/images/order` | Sắp xếp ảnh; ảnh đầu là ảnh đại diện | Seller | `imageIds[]` | 200 `Image[]` | 400 `VALIDATION_ERROR` |
| DELETE | `/api/seller/products/:id/images/:imageId` | Xóa ảnh | Seller | – | 204 | 404 `IMAGE_NOT_FOUND`; 400 `PRODUCT_NOT_PUBLISHABLE` khi xóa ảnh cuối của sản phẩm ACTIVE |

Validation: `name` 5–200 ký tự; `description` ≤ 10.000 ký tự; `price` nguyên, 1.000–500.000.000; `stock` nguyên, 0–1.000.000; `sku` 1–50 ký tự gồm chữ, số, gạch ngang; mỗi sản phẩm tối đa 30 variant; ảnh JPEG/PNG/WebP, ≤ 5MB.

## 8. Inventory Management

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/seller/inventory` | Tồn kho mọi variant của store | Seller | Query: `q?`, `lowStock?` (boolean), `page`, `limit` | 200 `[{ variantId, productId, productName, variantName, sku, quantity, lowStockThreshold }]` + `meta` | – |
| PATCH | `/api/seller/inventory/:variantId` | Cập nhật tồn kho | Seller | `quantity?` (đặt giá trị mới, ≥ 0), `lowStockThreshold?` | 200 bản ghi tồn kho | 404 `VARIANT_NOT_FOUND` |

Tồn kho công khai được trả qua field `stock` trong `ProductDetail.variants`. Việc trừ và hoàn kho theo đơn hàng là nội bộ, không có endpoint.

## 9. Shopping Cart

| Method | URL | Mục đích | Auth | Request body | Thành công | Lỗi riêng |
|--------|-----|----------|------|--------------|------------|-----------|
| GET | `/api/cart` | Xem giỏ hàng | Customer | – | 200 `Cart` | – |
| POST | `/api/cart/items` | Thêm vào giỏ, cộng dồn nếu đã có | Customer | `variantId`, `quantity` (≥ 1) | 201 `Cart` | 400 `VARIANT_NOT_AVAILABLE`, `CANNOT_BUY_OWN_PRODUCT`, `CART_LIMIT_REACHED`; 409 `INSUFFICIENT_STOCK` |
| PATCH | `/api/cart/items/:id` | Đổi số lượng | Customer | `quantity` (≥ 1) | 200 `Cart` | 404 `CART_ITEM_NOT_FOUND`; 409 `INSUFFICIENT_STOCK` |
| DELETE | `/api/cart/items/:id` | Xóa một item | Customer | – | 200 `Cart` | 404 `CART_ITEM_NOT_FOUND` |
| DELETE | `/api/cart` | Xóa toàn bộ giỏ | Customer | – | 204 | – |

`Cart`:

```json
{
  "itemCount": 3,
  "subtotal": 830000,
  "groups": [
    {
      "store": { "id": "…", "name": "Shop An", "slug": "shop-an" },
      "items": [
        {
          "id": "…", "variantId": "…", "productId": "…",
          "productName": "Áo thun cotton", "productSlug": "ao-thun-cotton-x8k2",
          "variantName": "Đỏ / L", "imageUrl": "…",
          "unitPrice": 150000, "quantity": 2, "lineTotal": 300000,
          "stock": 12, "available": true
        }
      ]
    }
  ]
}
```

`available = false` khi sản phẩm không còn ACTIVE, variant bị tắt hoặc hết hàng. `subtotal` chỉ tính item `available`.

## 10. Order Management

### 10.1 Customer

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| POST | `/api/orders/preview` | Tính tiền trước khi đặt, không tạo đơn | Customer | `cartItemIds[]`, `voucherCodes?[]` | 200 `{ groups, subtotal, shippingFee, shopDiscount, platformDiscount, total, platformVoucher }` | 400 `CART_EMPTY`, `ITEMS_NOT_AVAILABLE`, các lỗi `VOUCHER_*` (mục 10.3) |
| POST | `/api/orders` | Tạo đơn hàng (checkout) | Customer | `cartItemIds[]`, `addressId`, `paymentMethod` (`COD` hoặc `VNPAY`), `note?`, `voucherCodes?[]` | 201 `{ order, paymentUrl }` | 400 `CART_EMPTY`, `ITEMS_NOT_AVAILABLE`, `ORDER_TOTAL_EXCEEDED`, `PAYMENT_AMOUNT_TOO_LOW`, các lỗi `VOUCHER_*`; 404 `ADDRESS_NOT_FOUND`; 409 `INSUFFICIENT_STOCK` |
| GET | `/api/orders` | Lịch sử đơn | Customer | Query: `status?`, `page`, `limit` | 200 `OrderSummary[]` + `meta` | – |
| GET | `/api/orders/:id` | Chi tiết đơn | Customer | – | 200 `Order` | 404 `ORDER_NOT_FOUND` |
| POST | `/api/orders/:id/cancel` | Hủy toàn bộ đơn khi mọi seller order còn PENDING | Customer | `reason?` | 200 `Order` | 404 `ORDER_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION` |
| POST | `/api/orders/:id/seller-orders/:sellerOrderId/cancel` | Hủy một phần đơn còn PENDING | Customer | `reason?` | 200 `Order` | 404 `ORDER_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION` |
| POST | `/api/orders/:id/seller-orders/:sellerOrderId/confirm-received` | Xác nhận đã nhận hàng (DELIVERED → COMPLETED) | Customer | – | 200 `Order` | 404 `ORDER_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION` |

`paymentUrl` là `null` với COD; với VNPAY là URL để frontend chuyển hướng.

`order.refund` là `{ pendingAmount, refundedAmount }` khi đơn có khoản chờ hoàn hoặc đã hoàn, ngược lại là `null`.

Ví dụ checkout:

```http
POST /api/orders
Authorization: Bearer …

{
  "cartItemIds": ["c1…", "c2…"],
  "addressId": "a1…",
  "paymentMethod": "VNPAY",
  "note": "Giao giờ hành chính"
}
```

```json
{
  "success": true,
  "data": {
    "paymentUrl": "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html?…",
    "order": {
      "id": "…", "code": "ORD-20261110-K3P9ZQ",
      "status": "PENDING_PAYMENT", "paymentMethod": "VNPAY",
      "shipping": { "name": "Trần Thị C", "phone": "0901234567",
                    "address": "12 Tạ Quang Bửu, Bách Khoa, Hai Bà Trưng, Hà Nội" },
      "subtotal": 800000, "shippingFee": 60000, "total": 860000,
      "note": "Giao giờ hành chính",
      "payment": { "id": "…", "status": "PENDING", "expiresAt": "2026-11-10T08:45:00.000Z" },
      "refund": null,
      "sellerOrders": [
        {
          "id": "…", "code": "ORD-20261110-K3P9ZQ-1", "status": "PENDING",
          "store": { "id": "…", "name": "Shop An", "slug": "shop-an" },
          "subtotal": 300000, "shippingFee": 30000, "total": 330000,
          "items": [
            { "id": "…", "productId": "…", "productName": "Áo thun cotton",
              "variantName": "Đỏ / L", "imageUrl": "…",
              "unitPrice": 150000, "quantity": 2, "lineTotal": 300000,
              "reviewed": false }
          ]
        }
      ],
      "createdAt": "2026-11-10T08:30:00.000Z"
    }
  }
}
```

Lỗi `INSUFFICIENT_STOCK` trả `details` liệt kê từng variant thiếu hàng để frontend chỉ ra cho khách.

Khi có mã giảm giá, mỗi phần tử `groups` của preview và mỗi `sellerOrders` của đơn có thêm `shopDiscount`, `platformDiscount` và `total` đã trừ hai khoản đó; group của preview có `shopVoucher` (`{ code, name, scope, discountType, amount }` hoặc `null`). Đơn có `shopDiscount`, `platformDiscount` (tổng của các phần đơn) và `vouchers`: danh sách mã đã dùng, mỗi mã có thêm `sellerOrderId` (`null` với mã sàn) và `released` (`true` khi phần đơn hoặc đơn bị hủy và lượt dùng đã được trả lại).

### 10.2 Seller

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/seller/orders` | Đơn của store; không gồm đơn đang chờ thanh toán online | Seller | Query: `status?`, `q?` (mã đơn), `page`, `limit` | 200 `SellerOrder[]` + `meta` | – |
| GET | `/api/seller/orders/:id` | Chi tiết, kèm thông tin giao hàng | Seller | – | 200 `SellerOrder` | 404 `ORDER_NOT_FOUND` |
| PATCH | `/api/seller/orders/:id/status` | Chuyển trạng thái. Đơn online chưa thanh toán không chuyển được trạng thái nào, kể cả `CANCELLED` (chờ khách hủy hoặc hết hạn thanh toán) | Seller | `status`: `CONFIRMED`, `SHIPPING`, `DELIVERED` hoặc `CANCELLED`; `reason` bắt buộc khi hủy | 200 `SellerOrder` | 404 `ORDER_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION`, `ORDER_NOT_PAID` |

`:id` ở đây là id của **seller order**. Seller không bao giờ thấy phần đơn của store khác hay tổng tiền của cả đơn. `SellerOrder` có `shopDiscount`, `platformDiscount` và `shopVoucherCode`; `total` là số khách trả cho phần đơn, shop nhận `total + platformDiscount`.

### 10.3 Mã giảm giá ở checkout

| Method | URL | Mục đích | Auth | Query | Thành công |
|--------|-----|----------|------|-------|------------|
| GET | `/api/vouchers/available` | Mã của sàn và mã của các store trong giỏ mà khách còn dùng được lúc này | Customer | `storeIds` (danh sách UUID, phân cách dấu phẩy, tối đa 50) | 200 `[{ id, code, name, scope, storeId, discountType, discountValue, maxDiscount, minOrderValue, endsAt, remainingUses }]` |

Danh sách chỉ gồm mã đang bật, trong thời gian áp dụng, còn lượt và khách chưa dùng hết lượt của mình. Chưa xét `minOrderValue`: frontend hiển thị điều kiện, backend kiểm tra khi tính tiền. `remainingUses` là số lượt còn lại của chính khách đó (`null` nếu không giới hạn).

Quy tắc khi gửi `voucherCodes` (chữ thường được đổi sang chữ hoa):

- Tối đa 1 mã của sàn và 1 mã cho mỗi store có trong đơn.
- Mã của shop chỉ giảm cho phần đơn của store đó; mã của sàn giảm trên phần còn lại của cả đơn và được chia cho các phần đơn theo tỷ lệ. Cách tính đầy đủ ở doc 04 mục 4.1.
- `minOrderValue` so với tạm tính trước giảm giá: của store với mã shop, của cả đơn với mã sàn.
- Đơn VNPay sau giảm phải còn ít nhất 5.000đ, nếu không trả `PAYMENT_AMOUNT_TOO_LOW`.

| Mã lỗi | HTTP | Khi nào |
|--------|------|---------|
| `VOUCHER_NOT_FOUND` | 404 | Không có mã này |
| `VOUCHER_UNAVAILABLE` | 400 | Mã đang tắt, chưa tới hoặc đã quá thời gian áp dụng |
| `VOUCHER_USAGE_LIMIT_REACHED` | 400 | Mã đã hết lượt (kể cả khi lượt cuối vừa bị người khác dùng lúc đặt hàng) |
| `VOUCHER_USER_LIMIT_REACHED` | 400 | Khách đã dùng hết số lượt của mình |
| `VOUCHER_MIN_ORDER_NOT_MET` | 400 | Chưa đạt giá trị đơn tối thiểu |
| `VOUCHER_NOT_APPLICABLE` | 400 | Hai mã sàn, hai mã cho một store, mã của store không có trong đơn, hoặc mã không giảm được đồng nào |

Đặt hàng thành công thì mỗi mã được tính một lượt dùng, trong cùng transaction với đơn. Lượt được trả lại khi hủy: mã shop khi phần đơn của store đó bị hủy, mã sàn khi cả đơn bị hủy (khách, Seller hoặc Admin hủy, hay thanh toán VNPay hết hạn).

## 11. Payment

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/payments/order/:orderId` | Trạng thái thanh toán hiện tại của đơn | Customer | – | 200 `Payment` | 404 `ORDER_NOT_FOUND` |
| POST | `/api/payments/order/:orderId/retry` | Tạo lần thanh toán mới cho đơn còn hạn | Customer | – | 201 `{ payment, paymentUrl }` | 404 `ORDER_NOT_FOUND`; 409 `ORDER_ALREADY_PAID`, `PAYMENT_EXPIRED`, `PAYMENT_METHOD_NOT_ONLINE` |
| GET | `/api/payments/vnpay/ipn` | VNPay gọi để báo kết quả (server-to-server) | Public, xác thực bằng chữ ký | Query do VNPay gửi | 200 `{ RspCode, Message }` theo định dạng của VNPay | Mã lỗi trả trong `RspCode` |
| GET | `/api/payments/vnpay/return` | Kiểm tra chữ ký tham số trên URL return để frontend hiển thị kết quả; payment chưa ghi nhận tiền thì đối soát bằng querydr | Public | Query do VNPay gửi | 200 `{ orderId, orderCode, success, message }`; `message` là lý do thất bại theo mã lỗi VNPay | 400 `INVALID_SIGNATURE` |

Luồng thanh toán online:

```mermaid
sequenceDiagram
    actor C as Customer
    participant FE as Frontend
    participant BE as Backend
    participant VN as VNPay

    C->>FE: Bấm "Đặt hàng"
    FE->>BE: POST /api/orders (VNPAY)
    BE->>BE: Transaction: trừ kho, tạo order, payment PENDING
    BE-->>FE: 201 { order, paymentUrl }
    FE->>VN: Chuyển hướng tới paymentUrl
    C->>VN: Thanh toán
    VN->>BE: GET /api/payments/vnpay/ipn
    BE->>BE: Kiểm tra chữ ký, số tiền<br/>payment → PAID, order → PROCESSING
    BE-->>VN: RspCode 00
    VN->>FE: Chuyển hướng về /checkout/result?…
    FE->>BE: GET /api/payments/vnpay/return?…
    opt Payment vẫn PENDING (IPN chưa tới)
        BE->>VN: POST querydr (có chữ ký)
        VN-->>BE: vnp_TransactionStatus (có chữ ký)
        BE->>BE: Ghi nhận như IPN
    end
    BE-->>FE: { orderId, success }
    FE->>BE: GET /api/orders/:id
    FE-->>C: Hiển thị kết quả
```

IPN đến muộn (sau khi lần thanh toán đó đã EXPIRED/FAILED hoặc đơn đã bị hủy)
vẫn trả `RspCode 00` và vẫn được ghi nhận: đơn còn chờ thanh toán thì payment
chuyển PAID, đơn đã kết thúc thì chuyển REFUND_PENDING để Admin hoàn tiền. Mọi
IPN trùng của một giao dịch đã thành công đều trả `RspCode 00` (idempotent).

Endpoint `return` không phải kênh xác nhận chính: khách có thể đóng trình duyệt và không quay lại. Tham số bị sửa thì chữ ký sai và trả 400.

Nếu payment vẫn còn PENDING (IPN chưa tới), hoặc URL return báo thành công mà lần thanh toán đó đã FAILED/EXPIRED/CANCELLED (khách trả tiền bằng link cũ), endpoint gọi API **querydr** của VNPay (server-to-server, có chữ ký hai chiều) để hỏi trạng thái thật của giao dịch, rồi ghi nhận kết quả như một IPN:
- `vnp_TransactionStatus` `00` → PAID; `02` → FAILED.
- Các trạng thái khác giữ nguyên.
- Không hỏi được VNPay (lỗi mạng, VNPay trả mã lỗi như `99`) mà URL return có chữ ký đúng và báo thành công: ghi nhận PAID theo URL return, kiểm tra số tiền như IPN.

Job hết hạn cũng hỏi querydr trước khi hủy đơn quá hạn: VNPay xác nhận đã trả tiền thì đơn được ghi nhận PAID thay vì bị hủy. querydr chỉ chạy khi đã cấu hình `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET`.

Frontend sau khi về trang kết quả vẫn nên gọi lại `GET /api/orders/:id` vài lần (cách nhau 2 giây) nếu trạng thái vẫn là PENDING_PAYMENT, vì IPN có thể đến chậm hơn.

Các endpoint này không nhận bất kỳ dữ liệu thẻ nào; khách nhập thông tin thẻ trực tiếp trên trang của VNPay.

## 12. Review và Rating

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/products/:productId/reviews` | Review của sản phẩm | Public | Query: `rating?` (1–5), `page`, `limit` | 200 `Review[]` + `meta`; `meta.summary` gồm `ratingAvg`, `ratingCount`, `distribution` | 404 `PRODUCT_NOT_FOUND` |
| POST | `/api/reviews` | Viết review cho một order item | Customer | `orderItemId`, `rating` (1–5), `comment?` (≤ 1000 ký tự) | 201 `Review` | 403 `REVIEW_NOT_ALLOWED`; 404 `ORDER_ITEM_NOT_FOUND`; 409 `REVIEW_ALREADY_EXISTS` |
| PATCH | `/api/reviews/:id` | Sửa review của mình trong 7 ngày | Customer | `rating?`, `comment?` | 200 `Review` | 403 `REVIEW_EDIT_EXPIRED`; 404 `REVIEW_NOT_FOUND` |
| GET | `/api/reviews/me` | Review tôi đã viết | Customer | Query: `page`, `limit` | 200 `Review[]` + `meta` | – |

`Review`:

```json
{
  "id": "…", "rating": 5, "comment": "Vải đẹp, giao nhanh",
  "user": { "fullName": "Trần T** C", "avatarUrl": null },
  "variantName": "Đỏ / L",
  "createdAt": "2026-11-15T03:00:00.000Z"
}
```

Tên người đánh giá được che bớt khi hiển thị công khai.

## 13. Notification

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/notifications` | Danh sách thông báo | User | Query: `isRead?`, `page`, `limit` | 200 `Notification[]` + `meta` | – |
| GET | `/api/notifications/unread-count` | Số thông báo chưa đọc | User | – | 200 `{ count }` | – |
| PATCH | `/api/notifications/:id/read` | Đánh dấu đã đọc | User | – | 200 `Notification` | 404 `NOTIFICATION_NOT_FOUND` |
| PATCH | `/api/notifications/read-all` | Đánh dấu tất cả đã đọc | User | – | 200 `{ updated }` | – |

Giá trị `type`: `SELLER_APPROVED`, `SELLER_REJECTED`, `ORDER_NEW`, `SELLER_ORDER_UPDATED`, `ORDER_STATUS_CHANGED`, `PAYMENT_SUCCEEDED`, `PAYMENT_FAILED`, `PAYMENT_REFUNDED`, `STORE_NEW_PRODUCT`, `SYSTEM_ANNOUNCEMENT`, `ADMIN_SELLER_PENDING`, `ADMIN_REFUND_REQUIRED`.

Trang mà frontend mở khi bấm vào thông báo, và các trường của `data` được dùng:

| `type` | Trang mở ra | Trường trong `data` |
|--------|-------------|---------------------|
| `ORDER_NEW`, `SELLER_ORDER_UPDATED` | `/seller/orders/:sellerOrderId` | `sellerOrderId` |
| `ORDER_STATUS_CHANGED` | `/orders/:orderId`, cuộn tới đúng kiện hàng | `orderId`, `sellerOrderId` |
| `PAYMENT_SUCCEEDED`, `PAYMENT_FAILED`, `PAYMENT_REFUNDED` | `/orders/:orderId` | `orderId` |
| `SELLER_APPROVED` | `/seller` | – |
| `SELLER_REJECTED` | `/seller/register` | – |
| `STORE_NEW_PRODUCT` | `/products/:productSlug` | `productSlug` |
| `SYSTEM_ANNOUNCEMENT` | `link` nếu Admin có nhập | `link` |
| `ADMIN_SELLER_PENDING` | `/admin/sellers?q=:storeName` | `storeName` |
| `ADMIN_REFUND_REQUIRED` | `/admin/payments?q=:orderCode` | `orderCode` |

`ORDER_NEW` của đơn COD gửi ngay khi đặt. Đơn VNPay chỉ gửi sau khi khách trả tiền xong, vì trước đó Seller chưa thấy đơn trong danh sách và chưa được xác nhận. `SELLER_ORDER_UPDATED` gửi khi khách hoặc Admin hủy hay hoàn tất kiện hàng; Seller tự đổi trạng thái thì không gửi.

Hai loại `ADMIN_*` gửi cho mọi tài khoản ADMIN đang ACTIVE: khi có hồ sơ người bán mới hoặc gửi lại sau khi bị từ chối, và khi phát sinh khoản tiền online phải trả lại cho khách.

`STORE_NEW_PRODUCT` gửi cho mọi người theo dõi khi Seller đăng bán (ACTIVE) một sản phẩm lần đầu; ẩn rồi đăng bán lại không gửi nữa. `data`: `{ productId, productSlug, storeId, storeSlug }`, frontend bấm vào thì mở `/products/:productSlug`.

`SYSTEM_ANNOUNCEMENT` là thông báo hệ thống Admin gửi (mục 14.8). `data`: `{ announcementId, link }`; `link` là đường dẫn nội bộ hoặc `null`, frontend kiểm tra lại bằng `getSafeRedirect` trước khi mở.

## 14. Admin

Mọi endpoint trong mục này yêu cầu role ADMIN. Danh mục xem ở mục 6.

### 14.1 Người dùng

| Method | URL | Mục đích | Request | Thành công | Lỗi riêng |
|--------|-----|----------|---------|------------|-----------|
| GET | `/api/admin/users` | Danh sách người dùng | Query: `q?` (email, tên), `role?`, `status?`, `page`, `limit` | 200 `User[]` + `meta` | – |
| GET | `/api/admin/users/:id` | Chi tiết | – | 200 `User` kèm `orderCount`, `seller` | 404 `USER_NOT_FOUND` |
| PATCH | `/api/admin/users/:id/status` | Khóa hoặc mở khóa; khi khóa thì thu hồi mọi refresh token và chặn ngay access token còn hạn (mọi API cần đăng nhập trả 401) | `status`: `ACTIVE` hoặc `BANNED` | 200 `User` | 400 `CANNOT_BAN_SELF`; 404 `USER_NOT_FOUND` |

### 14.2 Người bán

| Method | URL | Mục đích | Request | Thành công | Lỗi riêng |
|--------|-----|----------|---------|------------|-----------|
| GET | `/api/admin/sellers` | Danh sách hồ sơ seller | Query: `status?`, `q?`, `page`, `limit` | 200 danh sách + `meta` | – |
| GET | `/api/admin/sellers/:id` | Chi tiết hồ sơ | – | 200 `{ seller, store, user }` | 404 `SELLER_NOT_FOUND` |
| PATCH | `/api/admin/sellers/:id/status` | Duyệt, từ chối, tạm ngưng, mở lại | `status`: `APPROVED`, `REJECTED` hoặc `SUSPENDED`; `reason` bắt buộc khi từ chối hoặc tạm ngưng | 200 `seller` | 404 `SELLER_NOT_FOUND`; 409 `INVALID_SELLER_STATUS` |

Chuyển trạng thái seller hợp lệ: PENDING → APPROVED hoặc REJECTED; APPROVED → SUSPENDED; SUSPENDED → APPROVED.

### 14.3 Sản phẩm và review

| Method | URL | Mục đích | Request | Thành công | Lỗi riêng |
|--------|-----|----------|---------|------------|-----------|
| GET | `/api/admin/products` | Mọi sản phẩm, mọi trạng thái | Query: `q?`, `status?`, `storeId?`, `categoryId?`, `page`, `limit` | 200 danh sách + `meta` | – |
| PATCH | `/api/admin/products/:id/status` | Cấm hoặc gỡ cấm | `status`: `BANNED` hoặc `HIDDEN`; `reason?` | 200 `{ id, status }` | 404 `PRODUCT_NOT_FOUND` |
| GET | `/api/admin/reviews` | Danh sách review để kiểm duyệt | Query: `productId?`, `isHidden?`, `page`, `limit` | 200 danh sách + `meta` | – |
| PATCH | `/api/admin/reviews/:id/visibility` | Ẩn hoặc hiện review; rating sản phẩm được tính lại | `isHidden` | 200 `Review` | 404 `REVIEW_NOT_FOUND` |

Gỡ cấm đưa sản phẩm về HIDDEN để Seller tự bật lại.

### 14.4 Đơn hàng và thanh toán

| Method | URL | Mục đích | Request | Thành công | Lỗi riêng |
|--------|-----|----------|---------|------------|-----------|
| GET | `/api/admin/orders` | Mọi đơn hàng | Query: `status?`, `q?` (mã đơn, email), `from?`, `to?`, `page`, `limit` | 200 danh sách + `meta` | – |
| GET | `/api/admin/orders/:id` | Chi tiết đơn, gồm mọi seller order và payment | – | 200 `Order` | 404 `ORDER_NOT_FOUND` |
| POST | `/api/admin/seller-orders/:id/cancel` | Hủy một seller order (PENDING hoặc CONFIRMED) | `reason` | 200 `SellerOrder` | 404 `ORDER_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION`, `ORDER_NOT_PAID` |
| POST | `/api/admin/seller-orders/:id/complete` | Hoàn tất thay khách (DELIVERED → COMPLETED) | – | 200 `SellerOrder` | 409 `INVALID_STATUS_TRANSITION` |
| GET | `/api/admin/payments` | Danh sách thanh toán | Query: `q?` (mã đơn hàng), `status?`, `page`, `limit` | 200 danh sách + `meta`; mỗi phần tử có `refundableAmount` (tổng phải trả lại khách), `refundedAmount`, `outstandingAmount` (còn phải hoàn) và `refunds[]` mới nhất trước | – |
| POST | `/api/admin/payments/:id/refund/vnpay` | Hoàn phần còn thiếu qua API refund của VNPay | `note?` | 200 `Payment`, kể cả khi VNPay từ chối hoặc chưa rõ kết quả: xem `refunds[0].status` và `message` | 404 `PAYMENT_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION`, `PAYMENT_METHOD_NOT_ONLINE`, `REFUND_IN_PROGRESS`; 503 `SERVICE_UNAVAILABLE` (chưa cấu hình VNPay) |
| PATCH | `/api/admin/payments/:id/refund` | Xác nhận đã tự chuyển khoản phần còn thiếu | `note?` | 200 `Payment` | 404 `PAYMENT_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION`, `REFUND_IN_PROGRESS` |
| PATCH | `/api/admin/payments/:id/refunds/:refundId` | Kết luận một yêu cầu hoàn VNPay còn PENDING sau khi tra cứu trên cổng VNPay. Chỉ dùng được sau khi gửi 30 giây | `succeeded`, `note?` | 200 `Payment` | 404 `REFUND_NOT_FOUND`; 409 `INVALID_STATUS_TRANSITION`, `REFUND_IN_PROGRESS` |

Client không gửi số tiền hoàn: server tính từ các kiện đã hủy (doc 04 mục 5.4).

### 14.5 Thống kê

| Method | URL | Mục đích | Query | Thành công |
|--------|-----|----------|-------|------------|
| GET | `/api/admin/stats/overview` | Số liệu tổng quan | – | 200 `{ userCount, sellerCount, pendingSellerCount, productCount, orderCount, revenue }` |
| GET | `/api/admin/stats/revenue` | Doanh thu toàn sàn theo ngày | `from`, `to` (tối đa 90 ngày) | 200 `[{ date, revenue, orderCount }]` |
| GET | `/api/admin/stats/top-stores` | Store doanh thu cao nhất | `from?`, `to?`, `limit?` | 200 `[{ storeId, name, revenue, orderCount }]` |

Doanh thu tính `total + platformDiscount` của seller order COMPLETED, giống thống kê của Seller (mục 5.3).

### 14.6 Mã giảm giá của sàn

| Method | URL | Mục đích | Request | Thành công | Lỗi riêng |
|--------|-----|----------|---------|------------|-----------|
| GET | `/api/admin/vouchers` | Mã của sàn | Query: `q?`, `state?`, `page`, `limit` | 200 `Voucher[]` + `meta` | – |
| POST | `/api/admin/vouchers` | Tạo mã của sàn | `VoucherInput` (mục 5.4) | 201 `Voucher` | 400 `VALIDATION_ERROR`; 409 `VOUCHER_CODE_TAKEN` |
| PATCH | `/api/admin/vouchers/:id` | Sửa, bật/tắt | Như mục 5.4 | 200 `Voucher` | 400 `VALIDATION_ERROR`; 404 `VOUCHER_NOT_FOUND` |
| DELETE | `/api/admin/vouchers/:id` | Xóa mã chưa được dùng | – | 204 | 404 `VOUCHER_NOT_FOUND`; 409 `VOUCHER_IN_USE` |

Mã của sàn và mã của shop dùng chung một không gian `code`. Chi tiết đơn của Admin (mục 14.4) có `shopDiscount`, `platformDiscount` và `vouchers` như đơn của khách.

### 14.7 Banner trang chủ

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/banners` | Banner đang hiển thị trên trang chủ: đang bật, đang trong khung giờ, theo `sortOrder`, tối đa 10 | Public | – | 200 `PublicBanner[]` | – |
| GET | `/api/admin/banners` | Mọi banner (kể cả đang tắt) | Admin | – | 200 `Banner[]` | – |
| POST | `/api/admin/banners` | Tạo banner, xếp cuối | Admin | `BannerInput` | 201 `Banner` | 400 `VALIDATION_ERROR`; 409 `BANNER_LIMIT_REACHED` (tối đa 20) |
| PATCH | `/api/admin/banners/:id` | Sửa, bật/tắt, đổi khung giờ | Admin | Các field của `BannerInput`, tùy chọn; `eyebrow`, `description`, `startsAt`, `endsAt` gửi `null` để xóa | 200 `Banner` | 400 `VALIDATION_ERROR`; 404 `BANNER_NOT_FOUND` |
| PUT | `/api/admin/banners/order` | Xếp lại thứ tự | Admin | `ids`: ID của **mọi** banner theo thứ tự mới | 200 `Banner[]` | 400 `VALIDATION_ERROR` (thiếu, thừa hoặc trùng ID) |
| DELETE | `/api/admin/banners/:id` | Xóa banner và ảnh của nó | Admin | – | 204 | 404 `BANNER_NOT_FOUND` |
| POST | `/api/admin/banners/:id/image` | Tải ảnh nền (multipart, field `file`; JPEG/PNG/WebP ≤ 5MB), thay ảnh cũ | Admin | `file` | 200 `Banner` | 400 `INVALID_FILE`; 404 `BANNER_NOT_FOUND` |
| DELETE | `/api/admin/banners/:id/image` | Gỡ ảnh nền | Admin | – | 200 `Banner` | 404 `BANNER_NOT_FOUND` |

`BannerInput`: `title` (≤ 120), `ctaLabel` (≤ 40), `linkUrl` (≤ 300), `eyebrow?` (≤ 60), `description?` (≤ 300), `theme?` (`TECH`, `FASHION`, `BOOKS`, `SELLER`, `PROMO`; mặc định `PROMO`), `isActive?` (mặc định `true`), `startsAt?`, `endsAt?` (ISO 8601, `endsAt` phải sau `startsAt`).

`linkUrl` chỉ nhận đường dẫn nội bộ: bắt đầu bằng đúng một `/`, không phải `//` hay `/\`, không có khoảng trắng hay ký tự điều khiển. Database có ràng buộc CHECK tương ứng. `PublicBanner` gồm `id`, `eyebrow`, `title`, `description`, `ctaLabel`, `linkUrl`, `theme`, `imageUrl`; `Banner` thêm `sortOrder`, `isActive`, `startsAt`, `endsAt`, `createdAt`, `updatedAt`.

Trang chủ không gọi được `GET /api/banners` thì dùng 4 banner mặc định có sẵn trong frontend; API trả danh sách rỗng thì ẩn khu vực banner.

### 14.8 Thông báo hệ thống

| Method | URL | Mục đích | Request | Thành công | Lỗi riêng |
|--------|-----|----------|---------|------------|-----------|
| POST | `/api/admin/announcements` | Gửi thông báo tới một nhóm người dùng | `title` (≤ 120), `body` (≤ 1000), `audience`, `link?` (đường dẫn nội bộ như `linkUrl` ở mục 14.7) | 201 `Announcement` (có `recipientCount`) | 400 `VALIDATION_ERROR`; 409 `NO_RECIPIENTS` |
| GET | `/api/admin/announcements` | Lịch sử đã gửi, mới nhất trước | Query: `page`, `limit` | 200 `Announcement[]` + `meta` | – |

`audience`: `ALL` (mọi người dùng), `CUSTOMERS` (chưa có hồ sơ seller đã duyệt), `SELLERS` (seller đã duyệt). Không gửi cho tài khoản BANNED và tài khoản có role ADMIN. Mỗi người nhận có một dòng `notifications` loại `SYSTEM_ANNOUNCEMENT` (mục 13), ghi bằng một câu `INSERT … SELECT` cùng transaction với lịch sử gửi. Endpoint giới hạn 10 lần gửi mỗi phút.

### 14.9 Xuất báo cáo CSV

| Method | URL | Mục đích | Query | Thành công | Lỗi riêng |
|--------|-----|----------|-------|------------|-----------|
| GET | `/api/admin/reports/orders.csv` | Mỗi dòng một seller order đặt trong khoảng ngày | `from?`, `to?`, `status?` (`SellerOrderStatus`) | 200 file CSV | 400 `VALIDATION_ERROR` |
| GET | `/api/admin/reports/revenue.csv` | Doanh thu theo ngày, có cả ngày bằng 0, dòng cuối là tổng | `from?`, `to?` | 200 file CSV | 400 `VALIDATION_ERROR` |

- Thiếu `from`/`to` thì lấy 30 ngày gần nhất; mỗi lần tối đa 366 ngày. Ngày tính theo giờ Việt Nam (UTC+7), doanh thu tính như mục 14.5.
- Báo cáo đơn hàng tối đa 50.000 dòng; vượt thì trả 400 và yêu cầu thu hẹp khoảng ngày.
- Response không bọc `{ success, data }`: `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="..."` (CORS cho frontend đọc header này), `Cache-Control: no-store`. Lỗi vẫn trả JSON như mục 1.5.
- File có BOM UTF-8 để Excel đọc đúng tiếng Việt, xuống dòng CRLF, chuỗi luôn đặt trong ngoặc kép. Ô bắt đầu bằng `=`, `+`, `-`, `@`, tab hoặc CR được thêm `'` phía trước để Excel không chạy như công thức (chống CSV injection).

### 14.10 Nhật ký thao tác

| Method | URL | Mục đích | Query | Thành công |
|--------|-----|----------|-------|------------|
| GET | `/api/admin/audit-logs` | Nhật ký thao tác của Admin, mới nhất trước | `action?`, `targetType?`, `targetId?`, `adminId?`, `from?`, `to?`, `page`, `limit` | 200 `AuditLog[]` + `meta` |

Mọi thao tác thay đổi dữ liệu của Admin (mục 6, 14.1–14.9) và mỗi lần xuất báo cáo được ghi một dòng **sau khi thành công**: `admin`, `action`, `targetType`, `targetId` (route param `:id`, hoặc `id` của bản ghi vừa tạo), `details` (body đã làm sạch, hoặc query với báo cáo; với file chỉ ghi loại và kích thước), `ip`, `createdAt`. Thao tác lỗi không được ghi.

`details` không bao giờ chứa khóa có tên giống `password`, `secret`, `token`, `otp`, `signature`, `hash`; chuỗi dài quá 300 ký tự bị cắt, mảng quá 50 phần tử bị cắt, cả `details` lớn quá 4KB thì chỉ ghi `{ truncated: true, originalBytes }`.

| `action` | `targetType` |
|----------|--------------|
| `USER_STATUS_UPDATED` | `USER` |
| `SELLER_STATUS_UPDATED` | `SELLER` |
| `PRODUCT_STATUS_UPDATED` | `PRODUCT` |
| `REVIEW_VISIBILITY_UPDATED` | `REVIEW` |
| `SELLER_ORDER_CANCELLED`, `SELLER_ORDER_COMPLETED` | `SELLER_ORDER` |
| `PAYMENT_REFUNDED` (hoàn thủ công), `PAYMENT_REFUND_REQUESTED`, `PAYMENT_REFUND_RESOLVED` | `PAYMENT` |
| `CATEGORY_CREATED`, `CATEGORY_UPDATED`, `CATEGORY_DELETED` | `CATEGORY` |
| `VOUCHER_CREATED`, `VOUCHER_UPDATED`, `VOUCHER_DELETED` | `VOUCHER` |
| `BANNER_CREATED`, `BANNER_UPDATED`, `BANNER_DELETED`, `BANNER_REORDERED`, `BANNER_IMAGE_UPDATED`, `BANNER_IMAGE_REMOVED` | `BANNER` |
| `ANNOUNCEMENT_SENT` | `ANNOUNCEMENT` |
| `REPORT_EXPORTED` (`targetId` = `orders` hoặc `revenue`) | `REPORT` |

## 15. Tổng hợp mã lỗi theo module

| Module | Mã lỗi |
|--------|--------|
| Chung | `VALIDATION_ERROR`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `PAYLOAD_TOO_LARGE`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE` |
| Auth | `EMAIL_ALREADY_EXISTS`, `INVALID_CREDENTIALS`, `ACCOUNT_BANNED`, `INVALID_REFRESH_TOKEN` |
| User | `USER_NOT_FOUND`, `WRONG_PASSWORD`, `ADDRESS_NOT_FOUND`, `ADDRESS_LIMIT_REACHED`, `CANNOT_BAN_SELF` |
| Seller | `SELLER_NOT_FOUND`, `SELLER_ALREADY_REGISTERED`, `SELLER_NOT_APPROVED`, `INVALID_SELLER_STATUS`, `STORE_NOT_FOUND` |
| Category | `CATEGORY_NOT_FOUND`, `CATEGORY_NOT_LEAF`, `CATEGORY_HAS_CHILDREN`, `CATEGORY_HAS_PRODUCTS`, `CATEGORY_DEPTH_EXCEEDED` |
| Product | `PRODUCT_NOT_FOUND`, `PRODUCT_BANNED`, `PRODUCT_NOT_PUBLISHABLE`, `VARIANT_NOT_FOUND`, `DUPLICATE_SKU`, `LAST_ACTIVE_VARIANT`, `VARIANT_HAS_ORDERS`, `IMAGE_NOT_FOUND`, `IMAGE_LIMIT_REACHED`, `INVALID_FILE` |
| Cart | `CART_ITEM_NOT_FOUND`, `VARIANT_NOT_AVAILABLE`, `CANNOT_BUY_OWN_PRODUCT`, `CART_LIMIT_REACHED` |
| Inventory | `INSUFFICIENT_STOCK` |
| Order | `ORDER_NOT_FOUND`, `ORDER_ITEM_NOT_FOUND`, `CART_EMPTY`, `ITEMS_NOT_AVAILABLE`, `ORDER_TOTAL_EXCEEDED`, `INVALID_STATUS_TRANSITION`, `ORDER_NOT_PAID` |
| Payment | `PAYMENT_NOT_FOUND`, `PAYMENT_EXPIRED`, `ORDER_ALREADY_PAID`, `PAYMENT_METHOD_NOT_ONLINE`, `INVALID_SIGNATURE`, `PAYMENT_AMOUNT_TOO_LOW`, `REFUND_NOT_FOUND`, `REFUND_IN_PROGRESS` |
| Voucher | `VOUCHER_NOT_FOUND`, `VOUCHER_UNAVAILABLE`, `VOUCHER_USAGE_LIMIT_REACHED`, `VOUCHER_USER_LIMIT_REACHED`, `VOUCHER_MIN_ORDER_NOT_MET`, `VOUCHER_NOT_APPLICABLE`, `VOUCHER_CODE_TAKEN`, `VOUCHER_IN_USE` |
| Review | `REVIEW_NOT_FOUND`, `REVIEW_NOT_ALLOWED`, `REVIEW_ALREADY_EXISTS`, `REVIEW_EDIT_EXPIRED` |
| Notification | `NOTIFICATION_NOT_FOUND` |
| Follow | `CANNOT_FOLLOW_OWN_STORE` (cùng `STORE_NOT_FOUND`) |
| Chat | `CONVERSATION_NOT_FOUND`, `CANNOT_CHAT_OWN_STORE`, `CHAT_STORE_UNAVAILABLE`, `CHAT_ATTACHMENT_INVALID` |
| Công cụ Admin | `BANNER_NOT_FOUND`, `BANNER_LIMIT_REACHED`, `NO_RECIPIENTS` |

Các mã lỗi được định nghĩa một lần trong `apps/api/src/common/errors/error-codes.ts`; frontend dùng chung danh sách này.

## 16. Theo dõi cửa hàng

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| GET | `/api/follows/stores` | Shop tôi đang theo dõi (chỉ shop còn hoạt động), mới theo dõi trước | Customer | Query: `page`, `limit` | 200 `FollowedStore[]` + `meta` | – |
| GET | `/api/follows/stores/:slug` | Tôi có đang theo dõi shop này không | Customer | – | 200 `FollowStatus` | 404 `STORE_NOT_FOUND` |
| PUT | `/api/follows/stores/:slug` | Theo dõi; gọi lại khi đã theo dõi vẫn 200 | Customer | – | 200 `FollowStatus` | 400 `CANNOT_FOLLOW_OWN_STORE`; 404 `STORE_NOT_FOUND` (không có, hoặc Seller chưa APPROVED) |
| DELETE | `/api/follows/stores/:slug` | Bỏ theo dõi; được cả khi shop đã ngừng hoạt động; gọi lại vẫn 200 | Customer | – | 200 `FollowStatus` | 404 `STORE_NOT_FOUND` |
| GET | `/api/follows/products` | Sản phẩm của các shop tôi đang theo dõi | Customer | Query như `GET /api/products` (mục 7.1) | 200 `ProductSummary[]` + `meta` | – |
| GET | `/api/seller/followers` | Người theo dõi store mình, mới nhất trước | Seller | Query: `page`, `limit` | 200 `StoreFollower[]` + `meta` | – |

`FollowStatus`: `{ storeId, following, followerCount, isOwnStore }`. `isOwnStore = true` khi người gọi là Seller của chính store đó; frontend ẩn nút theo dõi và nút chat.

`FollowedStore`: `{ id, name, slug, description, logoUrl, productCount, followerCount, followedAt }`.

`StoreFollower`: `{ userId, fullName, avatarUrl, followedAt }`. Không trả email của người theo dõi.

## 17. Chat khách – cửa hàng

Khách dùng `/api/conversations`, Seller dùng `/api/seller/conversations` (chỉ thấy cuộc trò chuyện của store mình). Hai bên có cùng các endpoint đọc, gửi, đánh dấu đã đọc; chỉ khách mở được cuộc mới. Admin không có endpoint đọc chat.

| Method | URL | Mục đích | Auth | Request | Thành công | Lỗi riêng |
|--------|-----|----------|------|---------|------------|-----------|
| POST | `/api/conversations` | Mở cuộc trò chuyện với store; đã có thì trả lại cuộc cũ | Customer | `storeId` | 200 `Conversation` | 400 `CANNOT_CHAT_OWN_STORE`; 404 `STORE_NOT_FOUND` |
| GET | `/api/conversations`, `/api/seller/conversations` | Các cuộc đã có tin nhắn, tin mới nhất trước | Customer / Seller | Query: `page`, `limit` | 200 `Conversation[]` + `meta` | – |
| GET | `…/conversations/unread-count` | Số tin chưa đọc (badge) | Customer / Seller | – | 200 `{ conversations, messages }` | – |
| GET | `…/conversations/:id` | Thông tin một cuộc (kể cả cuộc chưa có tin) | Customer / Seller | – | 200 `Conversation` | 404 `CONVERSATION_NOT_FOUND` |
| GET | `…/conversations/:id/messages` | Tin nhắn, cũ trước mới sau | Customer / Seller | Query: `limit` (mặc định 30, tối đa 100) và một trong `before`, `after` (ISO 8601) | 200 `{ messages: Message[], hasMore }` | 400 `VALIDATION_ERROR` (gửi cả `before` và `after`); 404 `CONVERSATION_NOT_FOUND` |
| POST | `…/conversations/:id/messages` | Gửi tin | Customer / Seller | `body?` (≤ 2.000 ký tự, cắt khoảng trắng hai đầu), `productId?` hoặc `orderId?` | 201 `Message` | 400 `VALIDATION_ERROR` (tin rỗng không kèm thẻ, kèm cả hai thẻ), `CHAT_ATTACHMENT_INVALID`, `CHAT_STORE_UNAVAILABLE` (khách gửi tới shop đã ngừng hoạt động); 404 `CONVERSATION_NOT_FOUND` |
| POST | `…/conversations/:id/read` | Đánh dấu đã đọc tới tin mới nhất | Customer / Seller | – | 200 `{ lastReadAt }` | 404 `CONVERSATION_NOT_FOUND` |

Đọc tin nhắn:

- Không có `after`: trang tin mới nhất, hoặc các tin cũ hơn `before` (cuộn lên). `hasMore` = còn tin cũ hơn.
- Có `after`: các tin mới hơn mốc đó, dùng cho polling với `createdAt` của tin cuối client đang có. `hasMore` = còn tin mới hơn chưa trả, client hỏi tiếp ngay. Tin trong một cuộc có `createdAt` tăng dần nghiêm ngặt (doc 04 mục 4.2), nên mốc này không bỏ sót tin.

Thẻ đính kèm (mỗi tin tối đa một):

- `productId`: sản phẩm ACTIVE, chưa xóa, của chính store trong cuộc trò chuyện.
- `orderId`: id đơn tổng của khách trong cuộc trò chuyện, có phần đơn của store đó. Seller cũng gắn lại được đơn này khi trả lời.

`Conversation`:

```json
{
  "id": "…",
  "store": { "id": "…", "name": "Shop An", "slug": "shop-an", "logoUrl": null, "isActive": true },
  "customer": { "id": "…", "fullName": "Trần Thị Bình", "avatarUrl": null },
  "lastMessageAt": "2026-12-18T02:57:10.123Z",
  "lastMessagePreview": "Shop ơi, túi này còn màu nâu không ạ?",
  "unreadCount": 1,
  "createdAt": "2026-12-18T02:56:58.000Z"
}
```

`store.isActive = false` khi Seller không còn APPROVED. `unreadCount` đếm tin của bên kia mà người gọi chưa đọc. Gửi tin cũng đánh dấu người gửi đã đọc tới tin đó.

`Message`:

```json
{
  "id": "…", "conversationId": "…", "senderRole": "CUSTOMER",
  "body": "Đơn này khi nào giao ạ?",
  "product": null,
  "order": {
    "orderId": "…", "orderCode": "ORD-20261218-4SBZTP",
    "sellerOrderId": "…", "sellerOrderCode": "ORD-20261218-4SBZTP-1",
    "status": "PENDING", "total": 279000, "createdAt": "…"
  },
  "createdAt": "2026-12-18T02:59:01.456Z"
}
```

`product` (khi có): `{ id, name, slug, thumbnailUrl, minPrice, isAvailable }`; `isAvailable = false` khi sản phẩm đã ẩn, bị cấm hoặc bị xóa sau khi gửi. `order` chỉ chứa phần đơn của store trong cuộc trò chuyện: khách mở `/orders/:orderId`, Seller mở `/seller/orders/:sellerOrderId`.

Nhịp polling của frontend: khung chat đang mở 3 giây (chỉ khi tab hiển thị), danh sách cuộc trò chuyện 15 giây, badge chưa đọc 30 giây.
