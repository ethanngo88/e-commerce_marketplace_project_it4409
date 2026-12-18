-- CreateEnum
CREATE TYPE "announcement_audience" AS ENUM ('ALL', 'CUSTOMERS', 'SELLERS');

-- CreateEnum
CREATE TYPE "banner_theme" AS ENUM ('TECH', 'FASHION', 'BOOKS', 'SELLER', 'PROMO');

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "admin_id" UUID NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "target_type" VARCHAR(30) NOT NULL,
    "target_id" VARCHAR(64),
    "details" JSONB,
    "ip" VARCHAR(64),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "admin_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "audience" "announcement_audience" NOT NULL,
    "link" VARCHAR(300),
    "recipient_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "banners" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "eyebrow" VARCHAR(60),
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(300),
    "cta_label" VARCHAR(40) NOT NULL,
    "link_url" VARCHAR(300) NOT NULL,
    "theme" "banner_theme" NOT NULL DEFAULT 'PROMO',
    "image_url" VARCHAR(500),
    "image_public_id" VARCHAR(255),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMPTZ,
    "ends_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "banners_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_admin_id_created_at_idx" ON "admin_audit_logs"("admin_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_target_type_target_id_idx" ON "admin_audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "admin_audit_logs_action_created_at_idx" ON "admin_audit_logs"("action", "created_at" DESC);

-- CreateIndex
CREATE INDEX "announcements_created_at_idx" ON "announcements"("created_at" DESC);

-- CreateIndex
CREATE INDEX "banners_is_active_sort_order_idx" ON "banners"("is_active", "sort_order");

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: ràng buộc Prisma schema chưa mô tả được (doc 04 mục 6.2).

-- Thông báo hệ thống: nội dung 1..1.000 ký tự; link chỉ là đường dẫn nội bộ
-- (một dấu / ở đầu, không phải // hay /\ để không thành URL sang tên miền khác).
ALTER TABLE announcements
  ADD CONSTRAINT chk_announcements_title_not_empty CHECK (btrim(title) <> ''),
  ADD CONSTRAINT chk_announcements_body_length CHECK (
    btrim(body) <> '' AND char_length(body) <= 1000
  ),
  ADD CONSTRAINT chk_announcements_link_internal CHECK (
    link IS NULL OR link ~ '^/([^/\\].*)?$'
  ),
  ADD CONSTRAINT chk_announcements_recipient_count CHECK (recipient_count >= 0);

-- Banner: link nội bộ, khung thời gian hợp lệ, thứ tự không âm.
ALTER TABLE banners
  ADD CONSTRAINT chk_banners_title_not_empty CHECK (btrim(title) <> ''),
  ADD CONSTRAINT chk_banners_cta_not_empty CHECK (btrim(cta_label) <> ''),
  ADD CONSTRAINT chk_banners_link_internal CHECK (link_url ~ '^/([^/\\].*)?$'),
  ADD CONSTRAINT chk_banners_time_window CHECK (
    starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at
  ),
  ADD CONSTRAINT chk_banners_sort_order CHECK (sort_order >= 0);

-- 4 banner đang hiển thị cố định trên trang chủ chuyển vào bảng để Admin sửa được.
INSERT INTO banners (eyebrow, title, description, cta_label, link_url, theme, sort_order, updated_at)
VALUES
  ('Tuần lễ công nghệ', 'Nâng cấp góc công nghệ của bạn',
   'Tai nghe, củ sạc nhanh, cáp USB-C và pin dự phòng từ nhiều cửa hàng: thêm vào một giỏ, thanh toán một lần.',
   'Mua ngay', '/products?categorySlug=dien-thoai-phu-kien', 'TECH', 0, now()),
  ('Thời trang nữ', 'Diện mạo mới cho mỗi ngày',
   'Váy hoa, đầm công sở, áo len cổ lọ và túi tote từ các shop thời trang đã được kiểm duyệt.',
   'Xem bộ sưu tập', '/products?categorySlug=thoi-trang-nu', 'FASHION', 1, now()),
  ('Góc đọc sách', 'Một cuốn sách hay cho cuối tuần',
   'Tiểu thuyết, truyện ngắn và sách kỹ năng giao tiếp, quản lý thời gian.',
   'Khám phá sách', '/products?categorySlug=sach', 'BOOKS', 2, now()),
  ('Dành cho người bán', 'Mở cửa hàng của bạn trên Marketplace',
   'Đăng ký người bán, chờ quản trị viên duyệt, rồi tự quản lý sản phẩm, tồn kho và đơn hàng.',
   'Đăng ký bán hàng', '/seller/register', 'SELLER', 3, now());
