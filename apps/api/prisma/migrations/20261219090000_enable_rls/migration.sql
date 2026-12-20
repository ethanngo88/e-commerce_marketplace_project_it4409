-- Viết tay: bật Row Level Security cho mọi bảng (doc 04 mục 6.4).
--
-- Trên Supabase, bảng trong schema `public` có thể được đọc và ghi qua Data API bằng
-- publishable key, mà key này ai cũng lấy được. Ứng dụng không dùng Data API: mọi truy
-- cập đi qua backend NestJS, kết nối bằng role sở hữu bảng nên RLS không áp dụng cho nó.
-- Vì vậy chỉ cần bật RLS và không tạo policy nào: Data API không đọc hay ghi được gì.
--
-- Trên PostgreSQL thường (Docker, CI) migration này không đổi hành vi của ứng dụng.
-- Bảng mới về sau phải tự bật RLS trong migration tạo bảng.

ALTER TABLE "users"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "roles"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_roles"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresh_tokens"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "addresses"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sellers"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stores"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "categories"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_images"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_variants"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "carts"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cart_items"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "seller_orders"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_items"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vouchers"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "voucher_redemptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reviews"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_follows"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversations"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "messages"            ENABLE ROW LEVEL SECURITY;

-- Bảng lịch sử của Prisma. Shadow database của `migrate dev` không có bảng này.
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

-- Lớp thứ hai: thu hồi quyền của hai role mà Data API sử dụng, nếu chúng tồn tại
-- (chỉ có trên Supabase). Chỉ đụng tới bảng của ứng dụng này.
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE '
        'users, roles, user_roles, refresh_tokens, '
        'addresses, sellers, stores, categories, '
        'products, product_images, product_variants, inventory, '
        'carts, cart_items, orders, seller_orders, '
        'order_items, payments, vouchers, voucher_redemptions, '
        'reviews, notifications, store_follows, conversations, '
        'messages '
        'FROM %I',
        api_role
      );
      IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON TABLE public._prisma_migrations FROM %I', api_role);
      END IF;
    END IF;
  END LOOP;
END
$$;
