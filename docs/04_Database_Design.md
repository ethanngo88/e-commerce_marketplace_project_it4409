# 04 – Database Design

Hệ quản trị: PostgreSQL. ORM: Prisma. Tài liệu này là nguồn tham chiếu để viết `schema.prisma`; khi schema thay đổi phải cập nhật tài liệu trong cùng Pull Request.

## 1. Quy ước chung

| Hạng mục | Quy ước | Lý do |
|----------|---------|-------|
| Tên bảng, cột | `snake_case`, bảng số nhiều; trong Prisma dùng `@@map` / `@map` để model vẫn là `camelCase` | Theo thông lệ của PostgreSQL và TypeScript |
| Primary key | `id UUID` sinh bằng `gen_random_uuid()` | Không lộ số lượng bản ghi qua URL, khó đoán |
| Tiền tệ | `INTEGER`, đơn vị VND | VND không có phần thập phân; tránh sai số số thực. Giới hạn: tổng một đơn < 2 tỷ đồng (validate ở checkout) |
| Thời gian | `TIMESTAMPTZ`; mọi bảng có `created_at`, bảng sửa được có `updated_at` | Tránh lỗi múi giờ |
| Trạng thái | PostgreSQL `ENUM` (Prisma `enum`) | Database tự chặn giá trị sai |
| Xóa | Soft delete (`deleted_at`) cho `products`; các bảng khác xóa thật hoặc dùng trạng thái | Đơn hàng cũ vẫn tham chiếu được sản phẩm |
| Foreign key | Luôn khai báo tường minh kèm hành vi `ON DELETE` | Toàn vẹn dữ liệu |

## 2. ERD

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned
    users ||--o{ refresh_tokens : owns
    users ||--o{ addresses : has
    users ||--o| sellers : "registers as"
    sellers ||--|| stores : owns
    users ||--o| carts : has
    users ||--o{ orders : places
    users ||--o{ reviews : writes
    users ||--o{ notifications : receives

    categories ||--o{ categories : "parent of"
    categories ||--o{ products : contains
    stores ||--o{ products : sells
    products ||--|{ product_variants : has
    products ||--o{ product_images : has
    product_variants ||--|| inventory : "stock of"
    products ||--o{ reviews : receives

    carts ||--o{ cart_items : contains
    product_variants ||--o{ cart_items : "added as"

    orders ||--|{ seller_orders : "split into"
    stores ||--o{ seller_orders : fulfills
    seller_orders ||--|{ order_items : contains
    product_variants ||--o{ order_items : "sold as"
    products ||--o{ order_items : "sold as"
    orders ||--o{ payments : "paid by"
    payments ||--o{ refunds : "refunded by"
    users |o--o{ refunds : "handles (admin)"
    order_items ||--o| reviews : "reviewed in"

    stores ||--o{ vouchers : issues
    vouchers ||--o{ voucher_redemptions : "redeemed as"
    orders ||--o{ voucher_redemptions : uses
    seller_orders ||--o{ voucher_redemptions : "discounted by"
    users ||--o{ voucher_redemptions : redeems

    users ||--o{ store_follows : follows
    stores ||--o{ store_follows : "followed by"
    users ||--o{ conversations : "chats with"
    stores ||--o{ conversations : "answers"
    conversations ||--o{ messages : contains
    users ||--o{ messages : sends
    products |o--o{ messages : "attached to"
    orders |o--o{ messages : "attached to"
    users ||--o{ admin_audit_logs : "performs (admin)"
    users ||--o{ announcements : "sends (admin)"

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar full_name
        varchar phone
        varchar avatar_url
        varchar avatar_public_id
        user_status status
        timestamptz created_at
        timestamptz updated_at
    }
    roles {
        int id PK
        varchar name UK
    }
    user_roles {
        uuid user_id PK,FK
        int role_id PK,FK
    }
    refresh_tokens {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }
    addresses {
        uuid id PK
        uuid user_id FK
        varchar recipient_name
        varchar phone
        varchar province
        varchar district
        varchar ward
        varchar street
        boolean is_default
    }
    sellers {
        uuid id PK
        uuid user_id FK,UK
        varchar business_name
        varchar phone
        varchar tax_code
        seller_status status
        text rejection_reason
        timestamptz approved_at
    }
    stores {
        uuid id PK
        uuid seller_id FK,UK
        varchar name
        varchar slug UK
        text description
        varchar logo_url
    }
    categories {
        uuid id PK
        uuid parent_id FK
        varchar name
        varchar slug UK
        boolean is_active
        int sort_order
    }
    products {
        uuid id PK
        uuid store_id FK
        uuid category_id FK
        varchar name
        varchar slug UK
        text description
        product_status status
        int min_price
        numeric rating_avg
        int rating_count
        int sold_count
        timestamptz published_at
        timestamptz deleted_at
    }
    product_images {
        uuid id PK
        uuid product_id FK
        varchar url
        varchar public_id
        int sort_order
    }
    product_variants {
        uuid id PK
        uuid product_id FK
        varchar sku
        varchar name
        jsonb attributes
        int price
        boolean is_active
    }
    inventory {
        uuid id PK
        uuid variant_id FK,UK
        int quantity
        int low_stock_threshold
        timestamptz updated_at
    }
    carts {
        uuid id PK
        uuid user_id FK,UK
    }
    cart_items {
        uuid id PK
        uuid cart_id FK
        uuid variant_id FK
        int quantity
    }
    orders {
        uuid id PK
        varchar code UK
        uuid customer_id FK
        order_status status
        payment_method payment_method
        varchar shipping_name
        varchar shipping_phone
        text shipping_address
        int subtotal
        int shipping_fee
        int shop_discount
        int platform_discount
        int total
        text note
    }
    seller_orders {
        uuid id PK
        varchar code UK
        uuid order_id FK
        uuid store_id FK
        seller_order_status status
        int subtotal
        int shipping_fee
        int shop_discount
        int platform_discount
        int total
        text cancel_reason
        timestamptz confirmed_at
        timestamptz shipped_at
        timestamptz delivered_at
        timestamptz completed_at
        timestamptz cancelled_at
    }
    order_items {
        uuid id PK
        uuid seller_order_id FK
        uuid product_id FK
        uuid variant_id FK
        varchar product_name
        varchar variant_name
        varchar sku
        varchar image_url
        int unit_price
        int quantity
        int line_total
    }
    vouchers {
        uuid id PK
        varchar code UK
        voucher_scope scope
        uuid store_id FK
        varchar name
        voucher_discount_type discount_type
        int discount_value
        int max_discount
        int min_order_value
        int usage_limit
        int per_user_limit
        int used_count
        timestamptz starts_at
        timestamptz ends_at
        boolean is_active
    }
    voucher_redemptions {
        uuid id PK
        uuid voucher_id FK
        uuid order_id FK
        uuid seller_order_id FK
        uuid user_id FK
        voucher_scope scope
        varchar code
        varchar name
        voucher_discount_type discount_type
        int amount
        timestamptz released_at
    }
    payments {
        uuid id PK
        uuid order_id FK
        payment_method method
        int amount
        payment_status status
        varchar provider_txn_id UK
        jsonb provider_payload
        timestamptz expires_at
        timestamptz paid_at
    }
    refunds {
        uuid id PK
        uuid payment_id FK
        uuid admin_id FK
        refund_method method
        int amount
        refund_status status
        varchar provider_txn_id
        varchar response_code
        varchar message
        varchar note
        jsonb provider_payload
        timestamptz completed_at
        timestamptz created_at
    }
    reviews {
        uuid id PK
        uuid order_item_id FK,UK
        uuid product_id FK
        uuid user_id FK
        smallint rating
        text comment
        boolean is_hidden
    }
    notifications {
        uuid id PK
        uuid user_id FK
        varchar type
        varchar title
        text body
        jsonb data
        boolean is_read
        timestamptz created_at
    }
    store_follows {
        uuid user_id PK,FK
        uuid store_id PK,FK
        timestamptz created_at
    }
    conversations {
        uuid id PK
        uuid customer_id FK
        uuid store_id FK
        timestamptz last_message_at
        varchar last_message_preview
        timestamptz customer_last_read_at
        timestamptz seller_last_read_at
    }
    messages {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        chat_participant sender_role
        text body
        uuid product_id FK
        uuid order_id FK
        timestamptz created_at
    }
    admin_audit_logs {
        uuid id PK
        uuid admin_id FK
        varchar action
        varchar target_type
        varchar target_id
        jsonb details
        varchar ip
        timestamptz created_at
    }
    announcements {
        uuid id PK
        uuid admin_id FK
        varchar title
        text body
        announcement_audience audience
        varchar link
        int recipient_count
        timestamptz created_at
    }
    banners {
        uuid id PK
        varchar eyebrow
        varchar title
        varchar description
        varchar cta_label
        varchar link_url
        banner_theme theme
        varchar image_url
        varchar image_public_id
        int sort_order
        boolean is_active
        timestamptz starts_at
        timestamptz ends_at
    }
```

So với danh sách entity dự kiến ban đầu (17 bảng), thiết kế bổ sung 3 bảng:

| Bảng thêm | Lý do |
|-----------|-------|
| `user_roles` | Bảng trung gian cho quan hệ N-N giữa `users` và `roles` |
| `refresh_tokens` | Cần để logout và xoay vòng refresh token |
| `seller_orders` | Cần để hỗ trợ đơn hàng nhiều Seller (mục 4) |

## 3. Phân tích quan hệ

### 3.1 Quan hệ 1-1

| Quan hệ | Cách cài đặt | Giải thích |
|---------|--------------|------------|
| `users` – `sellers` | `sellers.user_id` UNIQUE | Một tài khoản có tối đa một hồ sơ người bán. Tách bảng vì đa số user không phải seller, và hồ sơ seller có vòng đời duyệt riêng |
| `sellers` – `stores` | `stores.seller_id` UNIQUE | `sellers` chứa thông tin nội bộ (pháp lý, trạng thái duyệt); `stores` chứa thông tin công khai. Tách ra để API công khai không vô tình lộ thông tin nội bộ. Nếu sau này cho phép một seller nhiều store, chỉ cần bỏ ràng buộc UNIQUE |
| `users` – `carts` | `carts.user_id` UNIQUE | Mỗi khách một giỏ hàng |
| `product_variants` – `inventory` | `inventory.variant_id` UNIQUE | Tồn kho thay đổi rất thường xuyên và cần cập nhật có điều kiện; tách bảng giúp cập nhật kho không khóa dòng variant và phân rõ quyền sở hữu module (Product của M3, Inventory của M4) |
| `order_items` – `reviews` | `reviews.order_item_id` UNIQUE | Mỗi lần mua được đánh giá một lần |

### 3.2 Quan hệ 1-N

| Bên 1 | Bên N | ON DELETE | Ghi chú |
|-------|-------|-----------|---------|
| `users` | `addresses`, `refresh_tokens`, `notifications` | CASCADE | Dữ liệu phụ thuộc hoàn toàn vào user |
| `users` | `orders`, `reviews` | RESTRICT | Không xóa user đã có giao dịch; dùng `status = BANNED` |
| `categories` | `categories` (con) | RESTRICT | Tự tham chiếu qua `parent_id` |
| `categories` | `products` | RESTRICT | Không xóa danh mục còn sản phẩm |
| `stores` | `products`, `seller_orders` | RESTRICT | |
| `products` | `product_variants`, `product_images` | CASCADE | Trên thực tế sản phẩm chỉ soft delete |
| `carts` | `cart_items` | CASCADE | |
| `product_variants` | `cart_items` | CASCADE | Variant bị xóa thì biến mất khỏi giỏ |
| `orders` | `seller_orders` | RESTRICT | |
| `seller_orders` | `order_items` | RESTRICT | |
| `product_variants`, `products` | `order_items` | RESTRICT | Lịch sử đơn hàng phải còn nguyên; đây là lý do sản phẩm chỉ soft delete và variant đã bán chỉ được tắt `is_active` |
| `orders` | `payments` | RESTRICT | Một đơn có thể có nhiều lần thử thanh toán; tối đa một bản ghi PAID |
| `payments` | `refunds` | RESTRICT | Đơn nhiều shop hủy từng kiện nên một payment có thể hoàn nhiều lần |
| `users` | `refunds` (`admin_id`) | RESTRICT | Admin đã xử lý; null với các lần hoàn trước khi có bảng này |
| `products` | `reviews` | RESTRICT | `product_id` lưu lặp trên `reviews` để truy vấn review theo sản phẩm không phải join 3 bảng |
| `stores` | `vouchers` | RESTRICT | Mã của shop có `store_id`; mã của sàn để `NULL` |
| `vouchers`, `orders`, `seller_orders`, `users` | `voucher_redemptions` | RESTRICT | Lịch sử dùng mã phải còn nguyên; mã đã được dùng chỉ tắt được, không xóa được |
| `users`, `stores` | `store_follows` | CASCADE | Lượt theo dõi không có giá trị lịch sử |
| `users`, `stores` | `conversations` | RESTRICT | Một cuộc trò chuyện cho mỗi cặp khách – cửa hàng |
| `conversations` | `messages` | CASCADE | |
| `users` | `messages` (`sender_id`) | RESTRICT | |
| `products`, `orders` | `messages` | RESTRICT | Thẻ sản phẩm/đơn hàng trong tin nhắn; sản phẩm chỉ soft delete nên thẻ cũ vẫn mở được |
| `users` | `admin_audit_logs`, `announcements` (`admin_id`) | RESTRICT | Nhật ký và lịch sử gửi thông báo phải còn nguyên |

### 3.3 Quan hệ N-N

| Quan hệ | Bảng trung gian | Giải thích |
|---------|-----------------|------------|
| `users` – `roles` | `user_roles` | Một người có thể vừa là CUSTOMER vừa là SELLER. Dùng bảng thay vì một cột enum để thêm/bớt role không cần đổi cấu trúc |
| `carts` – `product_variants` | `cart_items` (có thêm `quantity`) | |
| `orders` – `product_variants` | `seller_orders` → `order_items` | Bảng trung gian mang dữ liệu snapshot |
| `users` – `stores` (theo dõi) | `store_follows` | Khóa chính kép `(user_id, store_id)`: theo dõi lại không tạo dòng trùng |

## 4. Thiết kế đơn hàng nhiều Seller

Đây là quyết định thiết kế quan trọng nhất.

**Vấn đề.** Khách đặt một lần gồm áo của Store A và giày của Store B. Khách muốn thanh toán một lần và thấy một đơn. Nhưng A và B đóng gói, giao hàng độc lập; A có thể đã giao trong khi B hủy. Một cột `status` trên `orders` không biểu diễn được tình huống đó, và nếu Seller truy vấn trực tiếp `orders` thì A sẽ thấy cả hàng của B.

**Giải pháp: mô hình 3 tầng.**

```mermaid
flowchart TB
    O["orders<br/>ORD-20261110-0001<br/>Khách: C · Tổng: 860.000đ<br/>1 lần thanh toán"]
    SO1["seller_orders<br/>Store A · 330.000đ<br/>status: SHIPPING"]
    SO2["seller_orders<br/>Store B · 530.000đ<br/>status: CANCELLED"]
    I1["order_items<br/>Áo thun × 2"]
    I2["order_items<br/>Giày × 1"]
    P["payments<br/>VNPAY · 860.000đ · PAID"]
    O --> SO1 --> I1
    O --> SO2 --> I2
    O --> P
```

| Tầng | Thuộc về | Chứa gì |
|------|----------|---------|
| `orders` | Customer | Địa chỉ giao hàng (snapshot), phương thức thanh toán, tổng tiền, trạng thái tổng |
| `seller_orders` | Store | Trạng thái xử lý và giao hàng, tiền hàng, phí ship của riêng store đó |
| `order_items` | Seller order | Snapshot sản phẩm, đơn giá, số lượng |

Hệ quả:

- Seller chỉ truy vấn `seller_orders WHERE store_id = :myStore`. Phân quyền đơn giản và an toàn.
- Mỗi kiện hàng có vòng đời riêng.
- Thanh toán gắn với `orders` nên khách chỉ trả tiền một lần.
- Doanh thu của Seller là `SUM(seller_orders.total)` với trạng thái COMPLETED.
- Ràng buộc `UNIQUE (order_id, store_id)` đảm bảo mỗi store chỉ có một seller order trong một đơn.

**Snapshot.** `order_items` lưu `product_name`, `variant_name`, `sku`, `image_url`, `unit_price` tại thời điểm đặt. Sau này Seller đổi giá hay đổi tên, đơn cũ vẫn hiển thị đúng. Tương tự, `orders` lưu `shipping_name`, `shipping_phone`, `shipping_address` thay vì tham chiếu `addresses`, vì khách có thể sửa hoặc xóa địa chỉ.

**Công thức tiền.**

```
order_items.line_total   = unit_price × quantity
seller_orders.subtotal   = Σ line_total
seller_orders.total      = subtotal + shipping_fee
orders.subtotal          = Σ seller_orders.subtotal
orders.shipping_fee      = Σ seller_orders.shipping_fee
orders.total             = orders.subtotal + orders.shipping_fee
payments.amount          = orders.total
```

Khi có mã giảm giá (mục 4.1), hai dòng `total` trừ thêm phần giảm:

```
seller_orders.total      = subtotal + shipping_fee − shop_discount − platform_discount
orders.shop_discount     = Σ seller_orders.shop_discount       (tương tự platform_discount)
orders.total             = orders.subtotal + orders.shipping_fee − shop_discount − platform_discount
```

Hai đẳng thức `total` được kiểm tra bằng CHECK constraint (mục 6.2). Doanh thu của Seller là
`SUM(seller_orders.total + seller_orders.platform_discount)`: phần giảm của mã sàn do sàn chịu
và trả lại cho shop, còn phần giảm của mã shop do shop chịu.

### 4.1 Mã giảm giá (voucher)

Có hai loại mã, phân biệt bằng `vouchers.scope`:

| Scope | Ai tạo | Áp vào | Ai chịu phần giảm |
|-------|--------|--------|-------------------|
| `PLATFORM` | Admin | Cả đơn hàng; mỗi đơn tối đa 1 mã | Sàn |
| `SHOP` | Seller | Phần đơn của cửa hàng đó; mỗi cửa hàng tối đa 1 mã | Shop |

Ba kiểu giảm (`discount_type`):

- `FIXED_AMOUNT`: giảm `discount_value` đồng (tối thiểu 1.000đ), không vượt quá tiền hàng.
- `PERCENTAGE`: giảm `discount_value` % tiền hàng (1–100), tối đa `max_discount` nếu có.
- `FREE_SHIPPING`: giảm phí vận chuyển, tối đa `max_discount` nếu có; `discount_value = 0`.

**Cách tính** (`voucher-pricing.ts`, hàm thuần, có unit test riêng):

1. Mã của shop tính trước, trên tiền hàng (hoặc phí ship) của riêng cửa hàng đó.
2. Mã của sàn tính sau, trên phần tiền hàng (hoặc phí ship) còn lại của cả đơn, rồi chia cho
   các seller order theo tỷ lệ phần còn lại đó (phương pháp phần dư lớn nhất, tổng các phần
   luôn bằng đúng số tiền giảm).
3. `min_order_value` so với tạm tính trước giảm giá: của cửa hàng với mã shop, của cả đơn với mã sàn.
4. Mã không giảm được đồng nào (ví dụ mã miễn ship khi phí ship đã về 0) bị từ chối thay vì áp im lặng.
5. Đơn VNPay sau giảm phải còn tối thiểu 5.000đ (giới hạn của cổng).

**Lượt dùng.** `used_count` tăng trong cùng transaction tạo đơn, bằng một câu `UPDATE ... WHERE
used_count < usage_limit` có điều kiện: hai khách tranh lượt cuối thì chỉ một người được. Giới
hạn mỗi khách (`per_user_limit`) đếm trên `voucher_redemptions` chưa trả lượt; các đơn của
cùng một khách đã chạy lần lượt nhờ khóa giỏ hàng (`SELECT ... FOR UPDATE` trên `carts`).

**Trả lượt.** Khi seller order bị hủy (khách, Seller, Admin hủy, hoặc thanh toán VNPay hết hạn),
mã shop của nó được trả lượt; mã sàn chỉ được trả khi cả đơn bị hủy. Trả lượt là đặt
`voucher_redemptions.released_at` và giảm `used_count`, mỗi dòng đúng một lần.

**Snapshot.** `voucher_redemptions` lưu `code`, `name`, `discount_type`, `amount` lúc đặt
hàng, nên Admin hay Seller sửa mã sau đó không làm thay đổi đơn cũ. Mã sàn có
`seller_order_id = NULL`; mã shop gắn với seller order của cửa hàng đó.

### 4.2 Theo dõi cửa hàng và chat

**Theo dõi.** `store_follows` chỉ có khóa kép và thời điểm theo dõi. Số người theo dõi đếm
trực tiếp bằng `COUNT(*)` theo index `(store_id, created_at)`, không lưu cột đếm trên `stores`.

**Thông báo sản phẩm mới.** `products.published_at` là lần đầu sản phẩm sang ACTIVE. Seller
đăng bán: câu `UPDATE ... WHERE published_at IS NULL` ghi mốc này, và chỉ request ghi được mới
phát `product.published`. Vì vậy ẩn rồi đăng bán lại, hay hai request đăng bán cùng lúc, đều
không gửi thông báo lần hai. Migration đặt `published_at = created_at` cho các sản phẩm đã từng
đăng bán trước đó.

**Chat.** Mỗi cặp khách – cửa hàng có đúng một `conversations` (unique
`(customer_id, store_id)`); Seller trả lời thay cửa hàng. Tin chưa đọc là tin của bên kia có
`created_at` sau `customer_last_read_at` (hoặc `seller_last_read_at`), nên không cần cột
`is_read` trên từng tin. `last_message_at`, `last_message_preview` lưu sẵn để danh sách cuộc
trò chuyện không phải đọc bảng `messages`.

Frontend hỏi tin mới bằng `created_at` của tin cuối (polling). Để mốc này không bỏ sót tin:

- Các cột thời gian của chat là `TIMESTAMPTZ(3)` (mili giây), khớp đúng `Date` của JavaScript.
- Gửi tin chạy trong transaction, khóa dòng `conversations` (`SELECT ... FOR UPDATE`) rồi đặt
  `created_at = max(now, last_message_at + 1ms)`. Tin trong một cuộc vì thế có thời điểm tăng
  dần nghiêm ngặt và theo đúng thứ tự commit.

### 4.3 Công cụ quản trị

**Nhật ký thao tác.** `admin_audit_logs` có một dòng cho mỗi thao tác thay đổi dữ liệu thành
công của Admin (doc 05 mục 14.10). Dòng được ghi sau khi thao tác đã commit, bởi một
interceptor chung, nên lỗi ghi nhật ký không làm hỏng thao tác; đổi lại, nhật ký không nằm
trong cùng transaction. `action`, `target_type` là chuỗi (không phải enum) để thêm loại thao
tác mới không cần migration. `details` là body đã làm sạch: không có mật khẩu, token hay chữ
ký, tối đa 4KB.

**Thông báo hệ thống.** Gửi một thông báo ghi một dòng `announcements` và một dòng
`notifications` cho mỗi người nhận, bằng một câu `INSERT … SELECT` trong cùng transaction,
nên số người nhận (`recipient_count`) luôn khớp với số thông báo đã ghi.

**Banner trang chủ.** `banners` thay cho danh sách banner cố định trong code frontend;
migration `admin_tools` thêm sẵn 4 banner đang dùng. Trang chủ lấy banner `is_active`, trong
khung `starts_at`–`ends_at`, theo `sort_order`. `link_url` và `announcements.link` chỉ là
đường dẫn nội bộ (CHECK `^/([^/\\].*)?$`), để banner hay thông báo không đưa người dùng sang
website khác.

**Row Level Security.** Migration `admin_tools_rls` bật RLS cho cả ba bảng, không tạo policy, và
thu hồi quyền của role `anon`, `authenticated` nếu có. Nhờ vậy nhật ký không đọc được qua Data API
khi database chạy trên Supabase; backend kết nối bằng role sở hữu bảng nên không bị ảnh hưởng.

## 5. Trạng thái đơn hàng và thanh toán

### 5.1 `seller_order_status`

```mermaid
stateDiagram-v2
    [*] --> PENDING: Tạo đơn
    PENDING --> CONFIRMED: Seller xác nhận
    PENDING --> CANCELLED: Customer / Seller / Admin hủy,<br/>hoặc thanh toán hết hạn
    CONFIRMED --> SHIPPING: Seller giao cho vận chuyển
    CONFIRMED --> CANCELLED: Seller / Admin hủy
    SHIPPING --> DELIVERED: Seller cập nhật đã giao
    DELIVERED --> COMPLETED: Customer xác nhận đã nhận
    COMPLETED --> [*]
    CANCELLED --> [*]
```

| Chuyển trạng thái | Ai được làm | Điều kiện | Tác động kèm theo |
|-------------------|-------------|-----------|-------------------|
| PENDING → CONFIRMED | Seller | `orders.status = PROCESSING` | Ghi `confirmed_at` |
| CONFIRMED → SHIPPING | Seller | – | Ghi `shipped_at` |
| SHIPPING → DELIVERED | Seller | – | Ghi `delivered_at` |
| DELIVERED → COMPLETED | Customer (Admin khi cần) | – | Ghi `completed_at`; cộng `sold_count` |
| PENDING → CANCELLED | Customer, Seller, Admin, hệ thống | – | Hoàn kho; ghi `cancel_reason` |
| CONFIRMED → CANCELLED | Seller, Admin | Bắt buộc có lý do | Hoàn kho |

Điều kiện ở dòng đầu ngăn Seller xử lý đơn online chưa được thanh toán.

### 5.2 `order_status`

Trạng thái của `orders` phản ánh thanh toán và tổng hợp từ các seller order.

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: Checkout VNPay
    [*] --> PROCESSING: Checkout COD
    PENDING_PAYMENT --> PROCESSING: Thanh toán thành công
    PENDING_PAYMENT --> CANCELLED: Hết hạn / khách hủy
    PROCESSING --> COMPLETED: Mọi seller order đã kết thúc,<br/>ít nhất một cái COMPLETED
    PROCESSING --> CANCELLED: Mọi seller order đều CANCELLED
    COMPLETED --> [*]
    CANCELLED --> [*]
```

Sau mỗi lần một seller order đổi trạng thái, `SellerOrderTransitionsService` tính lại trạng thái đơn tổng trong cùng transaction.

### 5.3 `payment_status`

```mermaid
stateDiagram-v2
    [*] --> PENDING: Tạo cùng đơn hàng
    PENDING --> PAID: IPN hợp lệ (VNPay)<br/>hoặc giao hàng xong (COD)
    PENDING --> FAILED: Cổng báo thất bại
    PENDING --> EXPIRED: Quá 15 phút (VNPay)
    PENDING --> CANCELLED: Đơn COD bị hủy
    PAID --> REFUND_PENDING: Hủy phần đơn đã trả tiền
    REFUND_PENDING --> REFUNDED: Đã hoàn đủ<br/>(API VNPay hoặc thủ công)
    REFUNDED --> REFUND_PENDING: Hủy thêm kiện khác<br/>của cùng đơn
    FAILED --> PAID: IPN thành công đến muộn,<br/>đơn còn chờ thanh toán
    EXPIRED --> PAID: IPN thành công đến muộn,<br/>đơn còn chờ thanh toán
    FAILED --> REFUND_PENDING: IPN thành công đến muộn,<br/>đơn đã kết thúc
    EXPIRED --> REFUND_PENDING: IPN thành công đến muộn,<br/>đơn đã kết thúc
    CANCELLED --> REFUND_PENDING: IPN thành công đến muộn,<br/>đơn đã kết thúc
    FAILED --> [*]
    EXPIRED --> [*]
    CANCELLED --> [*]
    REFUNDED --> [*]
```

- FAILED không hủy đơn ngay: khách được tạo lần thanh toán mới (bản ghi `payments` mới) khi đơn còn hạn.
- REFUND_PENDING nghĩa là còn tiền phải trả lại khách; cách hoàn ở mục 5.4.
- Các nhánh "IPN thành công đến muộn" xử lý trường hợp khách bị trừ tiền sau khi
  lần thanh toán đó đã đóng (hết hạn, cổng báo lỗi, đơn COD bị hủy). Tiền thật
  đã rời tài khoản khách nên hệ thống luôn ghi nhận giao dịch: nếu đơn vẫn đang
  chờ thanh toán và chưa có giao dịch nào thành công thì chuyển PAID (đồng thời
  đóng lần thanh toán PENDING còn sót để khách không bị trừ tiền hai lần), ngược
  lại chuyển REFUND_PENDING để Admin hoàn tiền. Không bao giờ bỏ qua IPN đó.

### 5.4 Hoàn tiền và `refund_status`

Số tiền phải hoàn của một payment do server tính, không nhận từ client:

- Payment trả tiền cho đơn: tổng `seller_orders.total` của các kiện đã hủy, không quá `payments.amount`.
- Payment khách trả trùng (đơn đã được trả bằng lần thanh toán khác): toàn bộ `payments.amount`.
- Đơn COD: luôn bằng 0. Khách chỉ trả tiền cho kiện đã giao, và kiện đã giao thì không hủy được nữa.
- Còn phải hoàn = số trên trừ tổng các dòng `refunds` SUCCEEDED. Về 0 thì payment chuyển REFUNDED.

```mermaid
stateDiagram-v2
    [*] --> PENDING: Gửi yêu cầu sang VNPay
    [*] --> SUCCEEDED: Admin đã tự chuyển khoản (MANUAL)
    PENDING --> SUCCEEDED: VNPay nhận hoàn,<br/>hoặc Admin tra cứu thấy đã hoàn
    PENDING --> FAILED: VNPay từ chối,<br/>hoặc Admin tra cứu thấy chưa hoàn
    SUCCEEDED --> [*]
    FAILED --> [*]
```

- Dòng PENDING được commit trước khi gọi VNPay. Timeout hay phản hồi không rõ ràng thì giữ PENDING: không được coi là thất bại, vì hoàn lại lần nữa có thể trả tiền hai lần.
- Mỗi payment có tối đa một dòng PENDING (partial unique index, mục 6.1), nên chưa kết luận yêu cầu trước thì không hoàn tiếp được, kể cả hoàn thủ công.
- `id` bỏ dấu gạch ngang là `vnp_RequestId` gửi sang VNPay, dùng để tra cứu.

### 5.5 Các enum khác

| Enum | Giá trị |
|------|---------|
| `user_status` | ACTIVE, BANNED |
| `seller_status` | PENDING, APPROVED, REJECTED, SUSPENDED |
| `product_status` | DRAFT, ACTIVE, HIDDEN, BANNED |
| `payment_method` | COD, VNPAY |
| `refund_method` | VNPAY, MANUAL |
| `voucher_scope` | PLATFORM, SHOP |
| `voucher_discount_type` | FIXED_AMOUNT, PERCENTAGE, FREE_SHIPPING |
| `chat_participant` | CUSTOMER, SELLER (bên gửi tin) |
| `announcement_audience` | ALL, CUSTOMERS, SELLERS |
| `banner_theme` | TECH, FASHION, BOOKS, SELLER, PROMO (nền và icon khi banner không có ảnh) |
| `roles.name` | CUSTOMER, SELLER, ADMIN |

## 6. Ràng buộc toàn vẹn

### 6.1 Unique constraints

| Bảng | Cột | Mục đích |
|------|-----|----------|
| `users` | `email` (lưu chữ thường) | Một email một tài khoản |
| `roles` | `name` | |
| `refresh_tokens` | `token_hash` | Tra cứu token |
| `sellers` | `user_id` | Quan hệ 1-1 |
| `stores` | `seller_id`; `slug` | Quan hệ 1-1; URL store |
| `categories` | `slug` | URL danh mục |
| `products` | `slug` | URL sản phẩm |
| `product_variants` | `(product_id, sku)` | SKU không trùng trong một sản phẩm |
| `inventory` | `variant_id` | Quan hệ 1-1 |
| `carts` | `user_id` | Mỗi user một giỏ |
| `cart_items` | `(cart_id, variant_id)` | Thêm trùng thì cộng số lượng |
| `orders` | `code` | Mã đơn hiển thị cho khách |
| `seller_orders` | `code`; `(order_id, store_id)` | Mỗi store một phần đơn |
| `payments` | `provider_txn_id` | Chống ghi nhận trùng giao dịch |
| `reviews` | `order_item_id` | Mỗi lần mua một review |
| `vouchers` | `code` | Mã nhập ở checkout, chung cho cả mã sàn và mã shop |
| `voucher_redemptions` | `(order_id, voucher_id)` | Một mã chỉ áp một lần trong một đơn |
| `store_follows` | `(user_id, store_id)` (khóa chính) | Mỗi người theo dõi một shop một lần |
| `conversations` | `(customer_id, store_id)` | Mỗi cặp khách – cửa hàng một cuộc trò chuyện |

Ngoài ra có hai partial unique index, viết bằng SQL trong migration vì Prisma schema chưa mô tả được:

```sql
-- Mỗi user chỉ có một địa chỉ mặc định
CREATE UNIQUE INDEX addresses_one_default_per_user
  ON addresses (user_id) WHERE is_default = true;

-- Mỗi đơn chỉ có tối đa một payment thành công
CREATE UNIQUE INDEX payments_one_paid_per_order
  ON payments (order_id) WHERE status = 'PAID';

-- Chưa rõ kết quả yêu cầu hoàn trước thì không được gửi yêu cầu mới
CREATE UNIQUE INDEX refunds_one_pending_per_payment_key
  ON refunds (payment_id) WHERE status = 'PENDING';
```

### 6.2 Check constraints

Cũng thêm bằng SQL trong migration:

| Bảng | Ràng buộc |
|------|-----------|
| `inventory` | `quantity >= 0` |
| `product_variants` | `price > 0` |
| `cart_items` | `quantity > 0` |
| `order_items` | `quantity > 0`, `unit_price >= 0` |
| `reviews` | `rating BETWEEN 1 AND 5` |
| `orders`, `seller_orders`, `payments` | Các cột tiền `>= 0` |
| `refunds` | `amount > 0` |
| `orders`, `seller_orders` | `total = subtotal + shipping_fee - shop_discount - platform_discount` |
| `vouchers` | Mã sàn không có `store_id`, mã shop phải có; `code` khớp `^[A-Z0-9]{4,20}$` |
| `vouchers` | Theo `discount_type`: FIXED_AMOUNT có `discount_value > 0` và không có `max_discount`; PERCENTAGE có `discount_value` 1–100; FREE_SHIPPING có `discount_value = 0` |
| `vouchers` | `max_discount > 0`, `per_user_limit >= 1`, `usage_limit >= 1`, `0 <= used_count <= usage_limit`, `ends_at > starts_at` |
| `voucher_redemptions` | `amount > 0`; mã sàn không gắn seller order, mã shop phải gắn |
| `messages` | `char_length(body) <= 2000`; `body` không rỗng trừ khi kèm thẻ; tối đa một thẻ (`product_id` hoặc `order_id`) |
| `announcements` | `title`, `body` không rỗng; `char_length(body) <= 1000`; `link` là đường dẫn nội bộ; `recipient_count >= 0` |
| `banners` | `title`, `cta_label` không rỗng; `link_url` là đường dẫn nội bộ; `ends_at > starts_at`; `sort_order >= 0` |

`CHECK (quantity >= 0)` trên `inventory` là lớp bảo vệ cuối cùng: kể cả khi code có lỗi, database vẫn từ chối tồn kho âm.

### 6.3 Dữ liệu dẫn xuất

Một số cột lưu sẵn giá trị tính được, để listing không phải aggregate mỗi lần:

| Cột | Tính từ | Cập nhật khi |
|-----|---------|--------------|
| `products.min_price` | `MIN(price)` của variant đang bật | Tạo/sửa/tắt variant |
| `products.rating_avg`, `rating_count` | `reviews` không bị ẩn | Tạo/sửa/ẩn review |
| `products.sold_count` | `order_items` thuộc seller order COMPLETED | Seller order → COMPLETED |

Chỉ module sở hữu (Products) được cập nhật các cột này, thông qua event.

### 6.4 Row Level Security

Migration `enable_rls` bật RLS cho mọi bảng và không tạo policy nào. Lý do: khi database chạy trên Supabase, bảng trong schema `public` có thể được truy cập qua Data API bằng publishable key, là key công khai. Ứng dụng không dùng Data API; backend kết nối bằng role sở hữu bảng nên không bị RLS chặn. Migration cũng thu hồi quyền trên các bảng này của role `anon` và `authenticated` nếu chúng tồn tại.

Bảng mới phải có `ALTER TABLE "<tên_bảng>" ENABLE ROW LEVEL SECURITY;` trong chính migration tạo bảng, vì Prisma schema không mô tả được RLS.

## 7. Indexes

PostgreSQL tự tạo index cho primary key và unique constraint, nhưng **không** tự tạo cho foreign key. Các index cần khai báo thêm:

| Bảng | Index | Phục vụ truy vấn |
|------|-------|------------------|
| `refresh_tokens` | `(user_id)` | Thu hồi mọi token của user |
| `addresses` | `(user_id)` | Sổ địa chỉ |
| `categories` | `(parent_id)` | Dựng cây danh mục |
| `products` | `(store_id, status)` | Seller xem sản phẩm của mình |
| `products` | `(category_id, status)` | Lọc theo danh mục |
| `products` | `(status, created_at DESC)` | Listing mới nhất |
| `products` | `(status, min_price)` | Lọc và sắp xếp theo giá |
| `products` | `(status, sold_count DESC)` | Bán chạy |
| `products` | GIN `gin_trgm_ops` trên `unaccent(lower(name))` | Tìm kiếm không dấu |
| `product_images` | `(product_id, sort_order)` | Ảnh của sản phẩm |
| `product_variants` | `(product_id)` | Variant của sản phẩm |
| `cart_items` | `(variant_id)` | Xóa cascade |
| `orders` | `(customer_id, created_at DESC)` | Lịch sử đơn |
| `orders` | `(status, created_at DESC)` | Admin lọc đơn |
| `seller_orders` | `(store_id, status, created_at DESC)` | Seller xem đơn theo trạng thái |
| `seller_orders` | `(store_id, completed_at)` | Thống kê doanh thu |
| `order_items` | `(seller_order_id)`; `(product_id)` | Chi tiết đơn; sản phẩm bán chạy |
| `payments` | `(order_id)` | Payment của đơn |
| `payments` | `(status, expires_at)` | Cron tìm payment hết hạn |
| `refunds` | `(payment_id, created_at DESC)` | Các lần hoàn của một payment, mới nhất trước |
| `reviews` | `(product_id, created_at DESC)` | Review của sản phẩm |
| `notifications` | `(user_id, is_read, created_at DESC)` | Danh sách và đếm chưa đọc |
| `vouchers` | `(scope, is_active, ends_at)` | Danh sách mã sàn còn dùng được ở checkout |
| `vouchers` | `(store_id, created_at DESC)` | Seller xem mã của mình; mã shop còn dùng được |
| `voucher_redemptions` | `(voucher_id, user_id)` | Đếm lượt dùng của một khách |
| `voucher_redemptions` | `(seller_order_id)` | Trả lượt khi hủy seller order |
| `store_follows` | `(store_id, created_at DESC)` | Người theo dõi của shop; đếm người theo dõi; gửi thông báo theo lô |
| `store_follows` | `(user_id, created_at DESC)` | Shop khách đang theo dõi |
| `conversations` | `(customer_id, last_message_at DESC)` | Hộp thư của khách |
| `conversations` | `(store_id, last_message_at DESC)` | Hộp thư của cửa hàng |
| `messages` | `(conversation_id, created_at DESC)` | Trang tin nhắn, polling tin mới, đếm chưa đọc |
| `admin_audit_logs` | `(created_at DESC)`; `(admin_id, created_at DESC)`; `(action, created_at DESC)` | Nhật ký mới nhất, lọc theo Admin, theo thao tác |
| `admin_audit_logs` | `(target_type, target_id)` | Lịch sử thao tác trên một đối tượng |
| `announcements` | `(created_at DESC)` | Lịch sử gửi thông báo |
| `banners` | `(is_active, sort_order)` | Banner đang hiển thị trên trang chủ |

Index tìm kiếm cần migration SQL thủ công:

```sql
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- unaccent() không IMMUTABLE nên phải bọc lại mới dùng được trong index
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent', $1) $$;

CREATE INDEX products_name_trgm_idx
  ON products USING gin (f_unaccent(lower(name)) gin_trgm_ops);
```

## 8. Ghi chú về một số bảng

- **`product_variants.attributes`** là JSONB, ví dụ `{"Màu": "Đỏ", "Size": "L"}`. Dùng JSONB thay cho các bảng thuộc tính chuẩn hóa (`attributes`, `attribute_values`) vì MVP không lọc theo thuộc tính. Nếu sau này cần lọc theo màu hay size thì chuẩn hóa sau.
- **`payments.provider_payload`** lưu dữ liệu thô từ cổng thanh toán để đối soát. Trường này không chứa dữ liệu thẻ, vì VNPay không gửi về.
- **`notifications.data`** là JSONB chứa thông tin để frontend điều hướng, ví dụ `{"orderId": "..."}`. Thông báo `STORE_NEW_PRODUCT` có `productSlug` để mở trang sản phẩm; `SYSTEM_ANNOUNCEMENT` có `announcementId` và `link`.
- **`users.avatar_public_id`** là `public_id` trên Cloudinary của avatar do người dùng tải lên, dùng để xóa ảnh cũ khi đổi hoặc gỡ. Hai lần đổi avatar cùng lúc chạy lần lượt (`SELECT ... FOR UPDATE` trên dòng user), nên không bỏ sót ảnh cũ nào.
- **`products.published_at`** chỉ ghi một lần (mục 4.2); Admin gỡ cấm về ACTIVE cũng ghi mốc này nếu còn trống nhưng không gửi thông báo.
- **`orders.code`** có dạng `ORD-YYYYMMDD-XXXXXX` (6 ký tự ngẫu nhiên). `seller_orders.code` là mã đơn kèm hậu tố `-1`, `-2`.
- **`roles`** dùng khóa `INT` vì là bảng danh mục cố định 3 dòng, được seed sẵn.

## 9. Quy trình thay đổi schema

1. Tạo Issue mô tả thay đổi, gắn nhãn `database`.
2. M1 duyệt thiết kế.
3. Sửa `schema.prisma`, chạy `npx prisma migrate dev --name <ten_mo_ta>`.
4. Commit cả `schema.prisma` và thư mục migration mới. Không sửa migration đã merge.
5. Cập nhật tài liệu này trong cùng PR.
6. Báo cả nhóm chạy `npx prisma migrate dev` sau khi pull.
