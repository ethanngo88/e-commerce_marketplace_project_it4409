# 03 – System Architecture

## 1. Lựa chọn kiến trúc: Modular Monolith

Backend là **một ứng dụng NestJS duy nhất**, chia thành các module nghiệp vụ độc lập, dùng chung một database PostgreSQL.

| Tiêu chí | Modular Monolith (chọn) | Microservices |
|----------|-------------------------|---------------|
| Triển khai | 1 container backend | Nhiều service, cần API gateway, service discovery |
| Transaction | Transaction database thông thường | Phải dùng saga, eventual consistency |
| Debug | Một process, một log | Phân tán, khó truy vết |
| Phù hợp nhóm 4 sinh viên, 8 tuần | Có | Không |

Checkout cần trừ kho, tạo đơn, xóa giỏ trong **một transaction**. Với monolith việc này là một lệnh `prisma.$transaction`; với microservices sẽ tốn nhiều tuần chỉ để làm đúng.

Để sau này tách service được, các module tuân theo quy tắc ở mục 4.

## 2. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Client"]
        Browser["Trình duyệt<br/>Guest · Customer · Seller · Admin"]
    end

    subgraph Web["Frontend – Next.js (App Router)"]
        Pages["Pages + Server Components<br/>(SSR cho trang chủ, listing, chi tiết)"]
        UI["React + Tailwind + shadcn/ui"]
        ApiClient["API Client<br/>(fetch wrapper, tự refresh token)"]
    end

    subgraph Api["Backend – NestJS Modular Monolith"]
        direction TB
        Cross["Global: ValidationPipe · JwtAuthGuard · RolesGuard<br/>ExceptionFilter · ResponseInterceptor · Throttler"]
        subgraph Core["Core (M3)"]
            Auth[Auth]
            Users[Users]
            Sellers[Sellers]
            Categories[Categories]
            Products[Products]
            Search[Search]
        end
        subgraph Commerce["Commerce (M4)"]
            Cart[Cart]
            Inventory[Inventory]
            Orders[Orders]
            Payments[Payments]
            Vouchers[Vouchers]
            Reviews[Reviews]
        end
        subgraph Platform["Platform (M1)"]
            Admin[Admin]
            Notifications[Notifications]
            Banners[Banners]
            Announcements[Announcements]
            Audit[Audit log]
        end
        subgraph Social["Social"]
            Follows[Follows]
            Chat[Chat]
        end
        Shared["Shared: PrismaService · ConfigService<br/>EventEmitter · UploadService · CacheService"]
    end

    subgraph Data["Data & External"]
        PG[("PostgreSQL")]
        Redis[("Redis<br/>cache, rate limit")]
        Cloudinary["Cloudinary<br/>lưu ảnh"]
        VNPay["VNPay Sandbox"]
    end

    Browser --> Pages
    Pages --> UI
    Pages --> ApiClient
    ApiClient -- "REST / JSON<br/>Bearer JWT" --> Cross
    Cross --> Core
    Cross --> Commerce
    Cross --> Platform
    Cross --> Social
    Core --> Shared
    Commerce --> Shared
    Platform --> Shared
    Social --> Shared
    Shared --> PG
    Shared --> Redis
    Shared --> Cloudinary
    Payments -- "tạo URL thanh toán" --> VNPay
    VNPay -- "IPN callback" --> Payments
    Browser -. "redirect thanh toán" .-> VNPay
```

## 3. Các tầng trong một module backend

```mermaid
flowchart LR
    Req["HTTP Request"] --> C["Controller<br/>route, DTO, guard"]
    C --> S["Service<br/>business logic"]
    S --> P["PrismaService<br/>truy cập DB"]
    S --> O["Service của module khác<br/>(qua export)"]
    S --> E["EventEmitter<br/>phát domain event"]
```

| Tầng | Trách nhiệm | Không được làm |
|------|-------------|----------------|
| Controller | Khai báo route, nhận DTO, gắn guard/role, gọi service | Chứa business logic, gọi Prisma |
| DTO | Định nghĩa và validate input bằng `class-validator` | – |
| Service | Business logic, kiểm tra quyền sở hữu, transaction | Phụ thuộc vào `Request`/`Response` của HTTP |
| PrismaService | Truy vấn database | – |

Với quy mô này, service gọi Prisma trực tiếp, không thêm tầng repository. Thêm repository chỉ làm tăng số file mà nhóm chưa cần.

Thành phần dùng chung trong `apps/api/src`, mọi module dùng theo cùng một cách:

| Thành phần | Dùng khi |
|------------|----------|
| `AppException` và `ErrorCode` (`common/errors/error-codes.ts`) | Ném lỗi nghiệp vụ, với mã có trong doc 05 mục 15 và message tiếng Việt. Exception có sẵn của NestJS (`NotFoundException`…) chỉ nhận message chung theo mã HTTP |
| `Paginated.of(data, page, limit, total)` (`common/pagination/paginated.ts`) | Service trả danh sách có phân trang; `ResponseInterceptor` chuyển thành `{ success, data, meta }` |
| `@RawResponse()` (`common/decorators/raw-response.decorator.ts`) | Endpoint phải trả định dạng do bên ngoài quy định, như IPN của VNPay. Lỗi vẫn đi qua exception filter, nên handler loại này tự bắt lỗi và trả mã lỗi theo định dạng của bên ngoài |
| `configureApp(app)` (`setup-app.ts`) | Cấu hình HTTP dùng chung: prefix `/api`, helmet, cookie, CORS, ValidationPipe, trust proxy. `main.ts` và mọi test tạo app đều gọi hàm này |
| `JwtAuthGuard`, `RolesGuard` (`common/guards/`) | Đăng ký toàn cục trong `AppModule`, chạy sau rate limit. Mọi route mặc định cần access token; thiếu hoặc sai token trả 401, sai role trả 403 |
| `@Public()` (`common/decorators/public.decorator.ts`) | Route không cần đăng nhập, ví dụ danh sách sản phẩm, health check |
| `@Roles(Role.ADMIN)` (`common/decorators/roles.decorator.ts`) | Route chỉ cho các role đã nêu. Kiểm tra seller APPROVED (`SELLER_NOT_APPROVED`) không nằm ở đây mà do module Seller (T-12) làm |
| `@CurrentUser()` (`common/decorators/current-user.decorator.ts`) | Lấy `AuthUser { id, email, roles }` của người đang gọi trong controller; `@CurrentUser('id')` lấy riêng id |

## 4. Quy tắc phụ thuộc giữa các module

1. **Mỗi module chỉ đọc/ghi các bảng của mình.** Cần dữ liệu của module khác thì gọi service mà module đó export. Ví dụ: `OrdersService` gọi `InventoryService.decrease()`, không tự `prisma.inventory.update()`.
2. **Ngoại lệ:** truy vấn chỉ đọc có join (ví dụ Admin thống kê, Search) được phép `include` bảng khác.
3. **Tác vụ phụ dùng event.** Module phát event, module khác lắng nghe; bên phát không biết bên nghe. Dùng `@nestjs/event-emitter`.
4. **Không phụ thuộc vòng.** Nếu A cần B và B cần A, chuyển một chiều thành event.
5. **Transaction xuyên module:** service nhận tham số `tx` (Prisma transaction client) tùy chọn để tham gia transaction của bên gọi.

Sơ đồ phụ thuộc cho phép:

```mermaid
flowchart LR
    Orders --> Cart
    Orders --> Inventory
    Orders --> Payments
    Orders --> Users
    Orders --> Vouchers
    Vouchers --> Sellers
    Cart --> Products
    Cart --> Inventory
    Products --> Inventory
    Products --> Sellers
    Products --> Categories
    Reviews --> Orders
    Reviews --> Products
    Sellers --> Users
    Admin --> Users & Sellers & Products & Orders & Vouchers
    Audit -. "interceptor sau thao tác Admin" .-> Admin
    Follows --> Products
    Follows --> Sellers
    Chat --> Sellers
    Notifications --> Follows
    Orders -. event .-> Notifications
    Products -. event .-> Notifications
    Payments -. event .-> Orders
    Sellers -. event .-> Notifications
```

Domain event dùng trong MVP:

| Event | Phát từ | Lắng nghe | Tác dụng |
|-------|---------|-----------|----------|
| `seller.submitted` | Sellers | Notifications | Báo Admin có hồ sơ chờ duyệt |
| `seller.approved`, `seller.rejected` | Sellers | Notifications | Báo cho người đăng ký |
| `order.created` | Orders | Notifications | Báo cho từng Seller có đơn mới; đơn VNPay thì chờ `payment.succeeded` |
| `seller-order.status-changed` | Orders | Notifications | Báo cho Customer; báo Seller khi khách hoặc Admin hủy, hoàn tất |
| `payment.succeeded` | Payments | Orders, Notifications | Order → PROCESSING; báo Customer; báo từng Seller có đơn mới |
| `payment.failed`, `payment.expired` | Payments | Orders, Notifications | Hủy đơn và hoàn kho (khi hết hạn) |
| `payment.refund-required` | Orders | Notifications | Báo Admin có khoản cần hoàn |
| `payment.refunded` | Payments | Notifications | Báo Customer đã hoàn tiền |
| `product.published` | Products | Notifications | Báo mọi người theo dõi shop (đọc danh sách qua `FollowsService`, theo lô 500 người) |

## 5. Cấu trúc repository (monorepo)

Một repo duy nhất để PR có thể thay đổi đồng thời API và tài liệu, và để Docker Compose chạy toàn bộ.

`apps/api` và `apps/web` là hai project npm độc lập, mỗi project có `package.json`, `node_modules` và `package-lock.json` riêng. Nhóm không dùng npm workspaces: project do công cụ khởi tạo của NestJS 12 sinh ra gọi Jest qua đường dẫn `./node_modules/jest`, và đường dẫn đó không còn đúng khi workspaces gom thư viện lên thư mục gốc.

```
marketplace/
├── apps/
│   ├── api/                          # NestJS
│   │   ├── prisma/
│   │   │   ├── schema.prisma         # owner: M1
│   │   │   ├── migrations/
│   │   │   └── seed.ts
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts         # owner: M1
│   │   │   ├── common/               # guards, decorators, filters, interceptors, pipes
│   │   │   ├── config/
│   │   │   ├── prisma/               # PrismaModule
│   │   │   └── modules/
│   │   │       ├── auth/
│   │   │       ├── users/
│   │   │       ├── sellers/
│   │   │       ├── categories/
│   │   │       ├── products/         # gồm cả search
│   │   │       ├── inventory/
│   │   │       ├── cart/
│   │   │       ├── orders/
│   │   │       ├── payments/
│   │   │       ├── vouchers/         # mã giảm giá của sàn và của shop
│   │   │       ├── follows/          # theo dõi cửa hàng
│   │   │       ├── chat/             # chat khách – cửa hàng
│   │   │       ├── reviews/
│   │   │       ├── notifications/
│   │   │       ├── announcements/    # thông báo hệ thống của Admin
│   │   │       ├── banners/          # banner trang chủ
│   │   │       ├── audit/            # nhật ký thao tác của Admin
│   │   │       └── admin/            # gồm cả xuất báo cáo CSV
│   │   └── test/                     # integration test
│   └── web/                          # Next.js
│       └── src/
│           ├── app/
│           │   ├── (shop)/           # trang chủ, products, cart, checkout, orders, account
│           │   ├── (auth)/           # login, register
│           │   ├── seller/           # Seller Center
│           │   └── admin/            # Admin Dashboard
│           ├── components/
│           │   ├── ui/               # shadcn/ui
│           │   └── <feature>/
│           ├── lib/                  # api client, utils
│           └── types/
├── e2e/                              # Playwright
├── docs/
├── .github/                          # workflows, PR/Issue template
├── docker-compose.yml
└── README.md
```

Mỗi ứng dụng có file `.env.example` riêng (doc 09 mục 3).

Cấu trúc bên trong một module backend:

```
modules/products/
├── products.module.ts
├── products.controller.ts
├── products.service.ts
├── products.service.spec.ts
└── dto/
    ├── create-product.dto.ts
    ├── update-product.dto.ts
    └── query-product.dto.ts
```

## 6. Đặc tả module

Mỗi module dưới đây nêu mục tiêu, entity, business logic và lỗi chính. API chi tiết ở [05_API_Documentation.md](05_API_Documentation.md); cấu trúc bảng ở [04_Database_Design.md](04_Database_Design.md); yêu cầu test ở [08_Testing_Plan.md](08_Testing_Plan.md).

### 6.1 Authentication (M3)

- **Mục tiêu:** xác thực danh tính và cấp token.
- **Entities:** `users`, `roles`, `user_roles`, `refresh_tokens`.
- **Business logic:**
  - Access token JWT sống 15 phút, payload `{ sub, email, roles }`, gửi qua header `Authorization: Bearer`.
  - Refresh token là chuỗi ngẫu nhiên, sống 7 ngày, gửi qua cookie `httpOnly`, `sameSite=lax`, `secure` ở production. Database chỉ lưu SHA-256 của token.
  - Rotation: mỗi lần refresh thu hồi token cũ, cấp token mới. Dùng lại token đã thu hồi thì thu hồi toàn bộ token của user đó. Riêng trong 30 giây sau khi xoay, token cũ vẫn đổi được ra đúng token kế tiếp, vì nhiều tab có thể refresh cùng lúc bằng một cookie. Token kế tiếp được suy ra bằng HMAC từ token cũ nên không phải lưu ở đâu. Đăng xuất, đổi mật khẩu và khóa tài khoản không có khoảng 30 giây này.
  - Sai mật khẩu 10 lần trong 15 phút với cùng một email thì email đó phải chờ (429), dù các lần thử đến từ nhiều IP.
  - Token hết hạn của user được xóa khi user đăng nhập.
  - `JwtAuthGuard` áp dụng toàn cục; route công khai đánh dấu `@Public()`. `RolesGuard` đọc `@Roles(...)`.
- **Validation:** email hợp lệ; mật khẩu ≥ 8 ký tự, có chữ và số.
- **Lỗi chính:** `EMAIL_ALREADY_EXISTS` (409), `INVALID_CREDENTIALS` (401), `ACCOUNT_BANNED` (403), `INVALID_REFRESH_TOKEN` (401).

### 6.2 User Management (M3)

- **Mục tiêu:** quản lý hồ sơ và sổ địa chỉ.
- **Entities:** `users`, `addresses`.
- **Business logic:** chỉ một địa chỉ mặc định mỗi user; địa chỉ đầu tiên tự thành mặc định; xóa địa chỉ mặc định thì địa chỉ mới nhất còn lại lên thay. Tối đa 10 địa chỉ.
- **Lỗi chính:** `WRONG_PASSWORD` (400), `ADDRESS_NOT_FOUND` (404), `ADDRESS_LIMIT_REACHED` (400).

### 6.3 Seller Management (M3)

- **Mục tiêu:** quy trình trở thành người bán và quản lý store.
- **Entities:** `sellers`, `stores`.
- **Business logic:** đăng ký tạo `sellers` (PENDING) và `stores` trong một transaction. Duyệt thì gán role SELLER. SUSPENDED thì sản phẩm của store không hiện trong search, đơn đang xử lý vẫn tiếp tục. Slug store sinh từ tên, thêm hậu tố nếu trùng.
- **Lỗi chính:** `SELLER_ALREADY_REGISTERED` (409), `SELLER_NOT_APPROVED` (403), `INVALID_SELLER_STATUS` (409).

### 6.4 Category Management (M3)

- **Mục tiêu:** tổ chức sản phẩm theo cây danh mục.
- **Entities:** `categories`.
- **Business logic:** tối đa 2 cấp; danh mục có con không nhận sản phẩm; không xóa khi còn con hoặc còn sản phẩm. Cây danh mục được cache Redis 10 phút, xóa cache khi Admin thay đổi.
- **Lỗi chính:** `CATEGORY_HAS_CHILDREN` (409), `CATEGORY_HAS_PRODUCTS` (409), `CATEGORY_DEPTH_EXCEEDED` (400).

### 6.5 Product Management (M3)

- **Mục tiêu:** Seller đăng bán và quản lý sản phẩm.
- **Entities:** `products`, `product_variants`, `product_images` (tạo kèm `inventory` qua `InventoryService`).
- **Business logic:**
  - Mọi sản phẩm có ít nhất một variant. Sản phẩm không có biến thể vẫn có một variant mặc định. Nhờ vậy Cart, Inventory, Order chỉ làm việc với `variant_id`.
  - `min_price` trên `products` được tính lại khi variant thay đổi, phục vụ lọc và sắp xếp theo giá.
  - Chuyển sang ACTIVE yêu cầu ≥ 1 ảnh và ≥ 1 variant đang bật. Sản phẩm BANNED chỉ Admin đổi được.
  - Upload ảnh: backend nhận file (Multer), kiểm tra loại và kích thước, đẩy lên Cloudinary, lưu `url` và `public_id`.
- **Lỗi chính:** `PRODUCT_NOT_FOUND` (404, gồm cả trường hợp sản phẩm thuộc store khác), `DUPLICATE_SKU` (409), `PRODUCT_NOT_PUBLISHABLE` (400), `INVALID_FILE` (400).

### 6.6 Search và Filtering (M3)

- **Mục tiêu:** giúp người mua tìm sản phẩm.
- **Triển khai:** nằm trong module `products`, là endpoint `GET /api/products`. Dùng PostgreSQL với extension `unaccent` và `pg_trgm` để tìm không dấu; từ khóa phải khớp đầu một từ. Danh sách của Admin và Seller cũng tìm không dấu (`common/utils/text-search.ts`). Không dùng Elasticsearch.
- **Business logic:** chỉ trả sản phẩm ACTIVE, chưa xóa, thuộc store của Seller APPROVED. Lọc danh mục cha bao gồm danh mục con. Sắp xếp luôn kèm `id` làm khóa phụ để phân trang ổn định.
- **Lỗi chính:** `VALIDATION_ERROR` (400) khi tham số sai.

### 6.7 Inventory Management (M4)

- **Mục tiêu:** đảm bảo số lượng tồn kho chính xác.
- **Entities:** `inventory`.
- **Business logic:**
  - `decrease(tx, variantId, qty)` thực hiện `UPDATE inventory SET quantity = quantity - :qty WHERE variant_id = :id AND quantity >= :qty`. Nếu không có dòng nào bị ảnh hưởng thì ném `INSUFFICIENT_STOCK`. Cách này an toàn với truy cập đồng thời mà không cần khóa tường minh.
  - `increase(tx, variantId, qty)` dùng khi hoàn kho.
  - Khi trừ kho cho nhiều variant, sắp xếp theo `variant_id` trước để tránh deadlock.
- **Lỗi chính:** `INSUFFICIENT_STOCK` (409), `VARIANT_NOT_FOUND` (404, gồm cả trường hợp variant thuộc store khác).

### 6.8 Shopping Cart (M4)

- **Mục tiêu:** lưu sản phẩm khách định mua.
- **Entities:** `carts`, `cart_items`.
- **Business logic:** cart tạo lười (lần đầu thêm hàng). Giỏ không lưu giá; giá luôn đọc từ variant hiện tại. Mỗi item trả về kèm cờ `available` và `stock`. Tối đa 50 dòng trong giỏ.
- **Lỗi chính:** `VARIANT_NOT_AVAILABLE` (400), `INSUFFICIENT_STOCK` (409), `CANNOT_BUY_OWN_PRODUCT` (400), `CART_ITEM_NOT_FOUND` (404).

### 6.9 Order Management (M4)

- **Mục tiêu:** chuyển giỏ hàng thành đơn hàng và theo dõi vòng đời đơn.
- **Entities:** `orders`, `seller_orders`, `order_items`.
- **Business logic – checkout** (trong một transaction):
  1. Đọc các cart item được chọn; kiểm tra variant và sản phẩm còn bán.
  2. Kiểm tra địa chỉ thuộc về user.
  3. Nhóm item theo store.
  4. Trừ kho từng variant qua `InventoryService.decrease`.
  5. Tạo `orders`, các `seller_orders`, các `order_items` (snapshot tên, giá, ảnh).
  6. Tạo bản ghi `payments` qua `PaymentsService`.
  7. Xóa các cart item đã mua.
  8. Sau khi commit, phát `order.created`.
- **State machine:** xem doc 04 mục 5. Mọi thay đổi trạng thái kiện hàng đi qua `SellerOrderTransitionsService.run()`: khóa đơn, kiểm tra điều kiện của từng vai trò, rồi trong cùng transaction hoàn kho hoặc cộng số đã bán, tính lại trạng thái đơn, trả lượt mã giảm giá và cập nhật thanh toán. Khách, Seller và Admin chỉ khác nhau ở điều kiện được phép.
- **Chia service:** `CheckoutService` (xem trước, đặt hàng), `OrdersService` (khách), `SellerOrdersService` (người bán), `SellerOrderTransitionsService` (đổi trạng thái).
- **Lỗi chính:** `CART_EMPTY` (400), `INSUFFICIENT_STOCK` (409), `ORDER_NOT_FOUND` (404), `INVALID_STATUS_TRANSITION` (409), `ORDER_NOT_PAID` (409).

### 6.10 Payment (M4)

- **Mục tiêu:** ghi nhận thanh toán cho đơn hàng.
- **Entities:** `payments`, `refunds`.
- **Business logic:**
  - Interface `PaymentProvider { createPaymentUrl(); verifyCallback(); }` với hai cài đặt: `CodProvider`, `VnpayProvider`. Thêm cổng mới không đụng đến `OrdersService`.
  - COD: payment PENDING, order sang PROCESSING ngay; payment thành PAID khi tất cả seller order của đơn đã giao.
  - VNPay: tạo URL có chữ ký, khách được chuyển hướng sang VNPay. Kết quả chính thức đến qua IPN; trang return chỉ để hiển thị.
  - IPN: kiểm tra chữ ký → kiểm tra số tiền → khóa đơn (`SELECT ... FOR UPDATE`) → cập nhật payment. Nếu payment đã PAID thì trả `RspCode 00` mà không làm gì thêm (idempotent), kể cả khi nhiều IPN đến song song.
  - IPN thành công đến sau khi lần thanh toán đó đã đóng (EXPIRED/FAILED/CANCELLED): tiền của khách đã bị trừ thật nên luôn được ghi nhận — đơn còn chờ thanh toán thì chuyển PAID (và đóng lần thanh toán PENDING còn sót), đơn đã kết thúc thì chuyển REFUND_PENDING cho Admin hoàn tiền (doc 04 mục 5.3).
  - IPN có thể không tới (máy local, mạng lỗi, server tạm tắt). Khi đã cấu hình khóa VNPay, backend hỏi trạng thái thật của giao dịch bằng API querydr của VNPay (chữ ký HMAC-SHA512 cả hai chiều):
    - lúc khách quay về trang return, nếu payment còn PENDING, hoặc URL return báo thành công mà lần thanh toán đó đã đóng (khách trả tiền bằng link cũ sau khi bấm "Thanh toán lại");
    - trước khi job hết hạn hủy đơn quá hạn.

    Kết quả đi qua đúng hàm ghi nhận của IPN (khóa đơn, chỉ đổi payment còn đúng trạng thái), nên IPN, querydr và job hết hạn chạy song song vẫn chỉ ghi nhận một lần. querydr lỗi hoặc không tìm thấy giao dịch thì giữ nguyên trạng thái như trước.

    Riêng lúc khách quay về mà không hỏi được VNPay (lỗi mạng, VNPay trả mã lỗi), backend ghi nhận kết quả **thành công** theo chính URL return: VNPay ký URL này bằng cùng khóa với IPN, và nó đi qua đúng các bước kiểm chữ ký, số tiền, khóa đơn của IPN. Nếu VNPay có trả lời querydr thì luôn theo câu trả lời đó.
  - Listener của event thanh toán chạy sau khi transaction commit và lỗi của nó chỉ được log, không làm IPN trả `99`: tiền đã ghi nhận xong. Job `reconcilePaidOrders()` mỗi phút phát lại `payment.succeeded` cho đơn đã có payment PAID quá 1 phút mà vẫn còn `PENDING_PAYMENT`.
  - Cron mỗi phút tìm payment PENDING quá `expires_at`, đánh dấu EXPIRED và phát event để hủy đơn; nếu payment đã EXPIRED mà đơn vẫn `PENDING_PAYMENT` (lần trước listener lỗi) thì phát lại event.
  - Không nhận và không lưu dữ liệu thẻ.
  - Hoàn tiền (`RefundsService`, quy tắc ở doc 04 mục 5.4): server tự tính số tiền từ các kiện đã hủy, ghi một dòng `refunds` PENDING và commit **trước** khi gọi API refund của VNPay. VNPay nhận thì chuyển SUCCEEDED, từ chối thì FAILED. Timeout, phản hồi sai chữ ký hay mã lạ là chưa rõ kết quả: giữ PENDING và chặn mọi lần hoàn mới cho tới khi Admin tra cứu trên cổng VNPay rồi kết luận, vì gửi lại có thể hoàn hai lần.
- **Lỗi chính:** `PAYMENT_NOT_FOUND` (404), `PAYMENT_EXPIRED` (409), `ORDER_ALREADY_PAID` (409), `INVALID_SIGNATURE` (400), `REFUND_IN_PROGRESS` (409).

### 6.11 Review và Rating (M4)

- **Mục tiêu:** người mua thật đánh giá sản phẩm.
- **Entities:** `reviews`.
- **Business logic:** review gắn với `order_item_id` nên chỉ người đã mua mới đánh giá được và mỗi lần mua một đánh giá. `rating_avg`, `rating_count` lưu sẵn trên `products`, tính lại qua event.
- **Lỗi chính:** `REVIEW_NOT_ALLOWED` (403), `REVIEW_ALREADY_EXISTS` (409), `REVIEW_EDIT_EXPIRED` (403).

### 6.12 Admin Dashboard (M1)

- **Mục tiêu:** công cụ quản trị và thống kê.
- **Entities:** `admin_audit_logs` (module Audit), `announcements` (Announcements), `banners` (Banners); phần còn lại đọc từ các bảng khác.
- **Business logic:** thao tác thay đổi dữ liệu (khóa user, duyệt seller, ban sản phẩm, hủy đơn) gọi service của module sở hữu. Thống kê dùng truy vấn aggregate; doanh thu chỉ tính seller order COMPLETED. Kết quả tổng quan cache Redis 30 giây.
- **Nhật ký thao tác:** handler gắn `@AuditLog({ action, targetType })`; `AdminAuditInterceptor` (interceptor toàn cục, chạy bên trong `ResponseInterceptor`) ghi một dòng sau khi handler thành công, với body đã bỏ khóa nhạy cảm. Thao tác mới của Admin chỉ cần thêm decorator.
- **Thông báo hệ thống:** một câu `INSERT … SELECT` ghi thông báo cho cả nhóm người nhận trong cùng transaction với lịch sử gửi; không đi qua event.
- **Banner:** `GET /api/banners` công khai cho trang chủ; Admin sửa nội dung, khung giờ, thứ tự và ảnh nền (Cloudinary, thư mục `marketplace/banners`).
- **Báo cáo CSV:** `AdminReportsService` tạo file trong bộ nhớ (tối đa 50.000 dòng), trả `StreamableFile`; ô có thể bị hiểu là công thức được thêm `'` phía trước.
- **Lỗi chính:** `FORBIDDEN` (403), `CANNOT_BAN_SELF` (400), `BANNER_NOT_FOUND` (404), `BANNER_LIMIT_REACHED`, `NO_RECIPIENTS` (409).

### 6.13 Notification (M1)

- **Mục tiêu:** báo cho người dùng các sự kiện liên quan.
- **Entities:** `notifications`.
- **Business logic:** chỉ lắng nghe event và ghi vào bảng. Lỗi khi tạo thông báo được log lại, không làm hỏng nghiệp vụ chính. Frontend polling số chưa đọc mỗi 30 giây. Trang mở ra khi bấm vào thông báo do frontend ghép từ `type` và `data` (`lib/notifications.ts`, bảng ở doc 05 mục 13).
- **Lỗi chính:** `NOTIFICATION_NOT_FOUND` (404).

### 6.14 Theo dõi cửa hàng (Follows)

- **Mục tiêu:** khách theo dõi shop yêu thích và biết khi shop có sản phẩm mới.
- **Entities:** `store_follows`.
- **Business logic:** theo dõi và bỏ theo dõi đều gọi lại được nhiều lần mà không lỗi. Chỉ theo dõi được shop có Seller APPROVED và không phải shop của chính mình; bỏ theo dõi thì luôn được, kể cả khi shop đã ngừng hoạt động. Danh sách "Shop đang theo dõi" chỉ gồm shop còn hoạt động. `GET /follows/products` dùng lại `ProductsService.searchPublic` với điều kiện `EXISTS` trên `store_follows` (đọc, không ghi). Khi Seller đăng bán sản phẩm lần đầu, Products phát `product.published`; Notifications đọc người theo dõi theo lô qua `FollowsService` rồi tạo thông báo `STORE_NEW_PRODUCT`. Seller chỉ thấy tên và ảnh đại diện của người theo dõi, không thấy email.
- **Lỗi chính:** `STORE_NOT_FOUND` (404), `CANNOT_FOLLOW_OWN_STORE` (400).

### 6.15 Chat khách – cửa hàng (Chat)

- **Mục tiêu:** khách hỏi shop về sản phẩm hoặc đơn hàng; Seller trả lời trong Seller Center.
- **Entities:** `conversations`, `messages`.
- **Business logic:** khách mở cuộc trò chuyện (đã có thì dùng lại), Seller chỉ trả lời. Tin nhắn chữ tối đa 2.000 ký tự, có thể kèm một thẻ: sản phẩm đang bán của chính cửa hàng đó, hoặc đơn hàng của khách có phần đơn của cửa hàng đó. Shop ngừng hoạt động thì khách vẫn đọc được nhưng không gửi thêm. Admin không có màn hình đọc chat. Không dùng WebSocket (stack ở doc 01 mục 4 giữ nguyên): khung chat đang mở hỏi tin mới mỗi 3 giây bằng `after=<createdAt của tin cuối>` (chỉ khi tab đang hiển thị), danh sách cuộc trò chuyện làm mới mỗi 15 giây, badge chưa đọc mỗi 30 giây như chuông thông báo. Cách ghi `created_at` để polling không bỏ sót tin: doc 04 mục 4.2.
- **Lỗi chính:** `CONVERSATION_NOT_FOUND` (404), `CANNOT_CHAT_OWN_STORE` (400), `CHAT_STORE_UNAVAILABLE` (400), `CHAT_ATTACHMENT_INVALID` (400), `STORE_NOT_FOUND` (404).

## 7. Kiến trúc frontend

| Khu vực | Route | Kỹ thuật render | Lý do |
|---------|-------|-----------------|-------|
| Trang chủ, listing, chi tiết sản phẩm, trang store | `/`, `/products`, `/products/[slug]`, `/stores/[slug]` | Server Components (SSR) | SEO, tải nhanh |
| Giỏ hàng, checkout, tài khoản, đơn hàng, tin nhắn | `/cart`, `/checkout`, `/account/*`, `/orders/*`, `/messages` | Client Components | Dữ liệu riêng tư, tương tác nhiều |
| Seller Center | `/seller/*` | Client Components | Ứng dụng quản trị |
| Admin Dashboard | `/admin/*` | Client Components | Ứng dụng quản trị |

- **Gọi API:** một wrapper duy nhất trong `lib/api.ts`, tự gắn access token, tự gọi `/auth/refresh` khi gặp 401 rồi thử lại một lần.
- **Lưu token:** access token giữ trong bộ nhớ (React context), refresh token nằm trong cookie httpOnly. Không lưu token vào `localStorage`; ở đó chỉ có dấu `marketplace.session` (`0` hoặc `1`) để khách chưa đăng nhập không phải gọi `/auth/refresh` ở mỗi trang.
- **Chuyển tiếp `/api`:** khi web và API nằm ở hai domain, `app/api/[...path]/route.ts` chuyển `/api/*` sang backend (`API_PROXY_TARGET`), để cookie `SameSite=Lax` vẫn gửi được (doc 09 mục 6.6).
- **Server state:** TanStack Query (cache, refetch, trạng thái loading/lỗi).
- **Form:** `useState` và kiểm tra ở client, backend kiểm tra lại toàn bộ và trả lỗi tiếng Việt.
- **Bảo vệ route:** `AccountShell`, `SellerShellLayout`, `AdminShellLayout` và các trang giỏ hàng, checkout chuyển về trang đăng nhập khi chưa có phiên; cả ba khu vực dùng chung `AuthProvider`; quyền thật sự do backend quyết định. Không dùng `middleware.ts` vì cookie refresh chỉ gửi tới `/api/auth`.

## 8. Bảo mật

| Mối nguy | Biện pháp |
|----------|-----------|
| Lộ mật khẩu | bcrypt; không log mật khẩu; không trả hash trong response |
| XSS | React tự escape; không dùng `dangerouslySetInnerHTML`; link lấy từ dữ liệu đi qua `getSafeRedirect` hoặc phải là đường dẫn nội bộ; CSP của frontend chỉ cho chạy script của chính website và chỉ cho gọi API (`next.config.ts`) |
| Token bị đánh cắp qua XSS | Access token ngắn hạn, giữ trong bộ nhớ; refresh token httpOnly |
| CSRF | API xác thực bằng Bearer token (trình duyệt không tự gửi). Cookie refresh token `sameSite=lax`, chỉ gửi tới `/api/auth`. `CsrfGuard` toàn cục: request ghi dữ liệu có `Origin` lạ, `Origin: null` hoặc `Sec-Fetch-Site: cross-site` trả 403; body dạng form/text trả 415 |
| IDOR (xem/sửa dữ liệu người khác) | Mọi truy vấn theo id đều kèm điều kiện chủ sở hữu trong service |
| SQL injection | Prisma; truy vấn raw dùng tagged template của Prisma (tham số hóa), cột sắp xếp lấy từ danh sách cố định; `ValidationPipe` từ chối object thay cho chuỗi |
| Brute force | `@nestjs/throttler` trên login, register (theo IP); giới hạn số lần sai mật khẩu theo email |
| Upload file độc hại | Kiểm tra MIME và kích thước; file lưu ở Cloudinary |
| Giả mạo callback thanh toán | Kiểm tra chữ ký HMAC và số tiền |
| Lộ secret | Biến môi trường; `.env` không commit |

## 9. Caching với Redis

Redis là tùy chọn, hệ thống vẫn chạy đúng khi không có cache. Chỉ cache dữ liệu đọc nhiều, ít thay đổi:

| Dữ liệu | Key | TTL | Xóa khi |
|---------|-----|-----|---------|
| Cây danh mục | `categories:tree` | 10 phút | Admin sửa danh mục |
| Thống kê Admin | `admin:stats:overview` | 30 giây | Hết hạn |
| Rate limit | do throttler quản lý | – | – |

Không cache giỏ hàng, tồn kho, đơn hàng.
