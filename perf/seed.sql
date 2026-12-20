-- Dữ liệu cho kiểm thử tải: thêm 20 shop, 10.000 sản phẩm (2 biến thể, 2 ảnh mỗi sản
-- phẩm) và 200 khách hàng có địa chỉ. Chạy sau `npx prisma db seed`, trên database riêng.
-- Mật khẩu của các tài khoản perf-* là SEED_USER_PASSWORD (dùng lại hash của customer).

BEGIN;

INSERT INTO users (email, password_hash, full_name, phone, updated_at)
SELECT format('perf-seller-%s@example.com', lpad(n::text, 2, '0')), c.password_hash,
       'Người bán ' || n, '09' || lpad(n::text, 8, '0'), now()
FROM generate_series(1, 20) n, (SELECT password_hash FROM users WHERE email = 'customer@example.com') c
ON CONFLICT (email) DO NOTHING;

INSERT INTO users (email, password_hash, full_name, phone, updated_at)
SELECT format('perf-user-%s@example.com', lpad(n::text, 3, '0')), c.password_hash,
       'Khách hàng ' || n, '08' || lpad(n::text, 8, '0'), now()
FROM generate_series(1, 200) n, (SELECT password_hash FROM users WHERE email = 'customer@example.com') c
ON CONFLICT (email) DO NOTHING;

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id FROM users u JOIN roles r
  ON r.name = 'CUSTOMER' OR (r.name = 'SELLER' AND u.email LIKE 'perf-seller-%')
WHERE u.email LIKE 'perf-%'
ON CONFLICT DO NOTHING;

INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street, is_default, updated_at)
SELECT u.id, u.full_name, u.phone, 'Hà Nội', 'Hai Bà Trưng', 'Bách Khoa', 'Số 1 Đại Cồ Việt', true, now()
FROM users u
WHERE u.email LIKE 'perf-user-%' AND NOT EXISTS (SELECT 1 FROM addresses a WHERE a.user_id = u.id);

INSERT INTO sellers (user_id, business_name, phone, status, approved_at, updated_at)
SELECT u.id, 'Hộ kinh doanh ' || u.full_name, u.phone, 'APPROVED', now(), now()
FROM users u WHERE u.email LIKE 'perf-seller-%'
ON CONFLICT DO NOTHING;

INSERT INTO stores (seller_id, name, slug, description, updated_at)
SELECT s.id, 'Cửa hàng ' || split_part(split_part(u.email, '@', 1), '-', 3),
       'perf-store-' || split_part(split_part(u.email, '@', 1), '-', 3),
       'Cửa hàng dùng cho kiểm thử tải', now()
FROM sellers s JOIN users u ON u.id = s.user_id WHERE u.email LIKE 'perf-seller-%'
ON CONFLICT DO NOTHING;

WITH leaf AS (
  SELECT c.id, row_number() OVER (ORDER BY c.slug) - 1 AS rn, count(*) OVER () AS total
  FROM categories c
  WHERE c.is_active AND NOT EXISTS (SELECT 1 FROM categories k WHERE k.parent_id = c.id)
), shop AS (
  SELECT id, row_number() OVER (ORDER BY slug) - 1 AS rn FROM stores WHERE slug LIKE 'perf-store-%'
), word AS (
  SELECT ARRAY['Áo thun','Quần jean','Váy hoa','Điện thoại','Tai nghe','Bàn phím','Nồi cơm','Đèn bàn',
               'Giày thể thao','Túi xách','Đồng hồ','Sách kỹ năng','Chảo chống dính','Balo','Loa mini','Ghế gấp'] AS noun,
         ARRAY['cao cấp','nhỏ gọn','chống nước','bền đẹp','thời trang','tiết kiệm điện','đa năng','không dây','mùa hè','gia đình'] AS adj,
         ARRAY['đen','trắng','xanh','đỏ','be','xám','nâu'] AS color
)
INSERT INTO products (store_id, category_id, name, slug, description, status, min_price,
                      rating_avg, rating_count, sold_count, published_at, created_at, updated_at)
SELECT shop.id, leaf.id,
       format('%s %s màu %s %s', noun[1 + n % 16], adj[1 + (n / 16) % 10], color[1 + (n / 7) % 7], n),
       'perf-san-pham-' || n,
       repeat('Sản phẩm dùng cho kiểm thử tải, mô tả dài tương đương sản phẩm thật. ', 8),
       'ACTIVE', 50000 + (n * 7919 % 2000) * 1000,
       round((3 + (n * 31 % 200) / 100.0)::numeric, 2), n * 17 % 300, n * 13 % 5000,
       now() - n * interval '3 minutes', now() - n * interval '3 minutes', now()
FROM generate_series(1, 10000) n, word
JOIN shop ON true JOIN leaf ON true
WHERE shop.rn = n % 20 AND leaf.rn = (n / 20) % leaf.total
ON CONFLICT (slug) DO NOTHING;

INSERT INTO product_variants (product_id, sku, name, attributes, price, updated_at)
SELECT p.id, 'PERF-' || v, 'Phân loại ' || v, jsonb_build_object('Phân loại', v::text), p.min_price + (v - 1) * 20000, now()
FROM products p, generate_series(1, 2) v WHERE p.slug LIKE 'perf-san-pham-%'
ON CONFLICT DO NOTHING;

INSERT INTO inventory (variant_id, quantity, updated_at)
SELECT v.id, 100000, now() FROM product_variants v JOIN products p ON p.id = v.product_id
WHERE p.slug LIKE 'perf-san-pham-%'
ON CONFLICT (variant_id) DO UPDATE SET quantity = 100000;

INSERT INTO product_images (product_id, url, public_id, sort_order)
SELECT p.id, 'https://placehold.co/600x600.png', 'perf/' || p.slug || '-' || i, i
FROM products p, generate_series(0, 1) i
WHERE p.slug LIKE 'perf-san-pham-%' AND NOT EXISTS (SELECT 1 FROM product_images x WHERE x.product_id = p.id);

COMMIT;

ANALYZE;
