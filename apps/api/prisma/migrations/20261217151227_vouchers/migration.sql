-- CreateEnum
CREATE TYPE "voucher_scope" AS ENUM ('PLATFORM', 'SHOP');

-- CreateEnum
CREATE TYPE "voucher_discount_type" AS ENUM ('FIXED_AMOUNT', 'PERCENTAGE', 'FREE_SHIPPING');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "platform_discount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shop_discount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "seller_orders" ADD COLUMN     "platform_discount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shop_discount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "vouchers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "scope" "voucher_scope" NOT NULL,
    "store_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "discount_type" "voucher_discount_type" NOT NULL,
    "discount_value" INTEGER NOT NULL,
    "max_discount" INTEGER,
    "min_order_value" INTEGER NOT NULL DEFAULT 0,
    "usage_limit" INTEGER,
    "per_user_limit" INTEGER NOT NULL DEFAULT 1,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_redemptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voucher_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "seller_order_id" UUID,
    "user_id" UUID NOT NULL,
    "scope" "voucher_scope" NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "discount_type" "voucher_discount_type" NOT NULL,
    "amount" INTEGER NOT NULL,
    "released_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voucher_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_code_key" ON "vouchers"("code");

-- CreateIndex
CREATE INDEX "vouchers_scope_is_active_ends_at_idx" ON "vouchers"("scope", "is_active", "ends_at");

-- CreateIndex
CREATE INDEX "vouchers_store_id_created_at_idx" ON "vouchers"("store_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "voucher_redemptions_voucher_id_user_id_idx" ON "voucher_redemptions"("voucher_id", "user_id");

-- CreateIndex
CREATE INDEX "voucher_redemptions_seller_order_id_idx" ON "voucher_redemptions"("seller_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_redemptions_order_id_voucher_id_key" ON "voucher_redemptions"("order_id", "voucher_id");

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_seller_order_id_fkey" FOREIGN KEY ("seller_order_id") REFERENCES "seller_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Ràng buộc nghiệp vụ của voucher (docs/04_Database_Design.md mục 6.2)
-- ============================================================================

ALTER TABLE vouchers
  ADD CONSTRAINT chk_vouchers_scope_store CHECK ((scope = 'SHOP') = (store_id IS NOT NULL)),
  ADD CONSTRAINT chk_vouchers_code_format CHECK (code ~ '^[A-Z0-9]{4,20}$'),
  ADD CONSTRAINT chk_vouchers_discount_value CHECK (
    (discount_type = 'FIXED_AMOUNT' AND discount_value > 0 AND max_discount IS NULL)
    OR (discount_type = 'PERCENTAGE' AND discount_value BETWEEN 1 AND 100)
    OR (discount_type = 'FREE_SHIPPING' AND discount_value = 0)
  ),
  ADD CONSTRAINT chk_vouchers_max_discount_positive CHECK (max_discount IS NULL OR max_discount > 0),
  ADD CONSTRAINT chk_vouchers_limits CHECK (
    min_order_value >= 0
    AND per_user_limit > 0
    AND used_count >= 0
    AND (usage_limit IS NULL OR (usage_limit > 0 AND used_count <= usage_limit))
  ),
  ADD CONSTRAINT chk_vouchers_period CHECK (ends_at > starts_at);

ALTER TABLE voucher_redemptions
  ADD CONSTRAINT chk_voucher_redemptions_amount_positive CHECK (amount > 0),
  ADD CONSTRAINT chk_voucher_redemptions_scope_seller_order CHECK ((scope = 'SHOP') = (seller_order_id IS NOT NULL));

-- Tiền khách trả luôn bằng tạm tính + phí ship - giảm giá. Đơn cũ có giảm giá 0 nên vẫn thỏa.
ALTER TABLE orders
  ADD CONSTRAINT chk_orders_discounts CHECK (
    shop_discount >= 0
    AND platform_discount >= 0
    AND total = subtotal + shipping_fee - shop_discount - platform_discount
  );

ALTER TABLE seller_orders
  ADD CONSTRAINT chk_seller_orders_discounts CHECK (
    shop_discount >= 0
    AND platform_discount >= 0
    AND total = subtotal + shipping_fee - shop_discount - platform_discount
  );
