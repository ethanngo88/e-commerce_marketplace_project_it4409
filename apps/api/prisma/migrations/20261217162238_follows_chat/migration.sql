-- CreateEnum
CREATE TYPE "chat_participant" AS ENUM ('CUSTOMER', 'SELLER');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "published_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "store_follows" (
    "user_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_follows_pkey" PRIMARY KEY ("user_id","store_id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "last_message_at" TIMESTAMPTZ(3),
    "last_message_preview" VARCHAR(120),
    "customer_last_read_at" TIMESTAMPTZ(3),
    "seller_last_read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "sender_role" "chat_participant" NOT NULL,
    "body" TEXT NOT NULL,
    "product_id" UUID,
    "order_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "store_follows_store_id_created_at_idx" ON "store_follows"("store_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "store_follows_user_id_created_at_idx" ON "store_follows"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "conversations_customer_id_last_message_at_idx" ON "conversations"("customer_id", "last_message_at" DESC);

-- CreateIndex
CREATE INDEX "conversations_store_id_last_message_at_idx" ON "conversations"("store_id", "last_message_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "conversations_customer_id_store_id_key" ON "conversations"("customer_id", "store_id");

-- CreateIndex
CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "store_follows" ADD CONSTRAINT "store_follows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_follows" ADD CONSTRAINT "store_follows_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: ràng buộc Prisma schema chưa mô tả được (doc 04 mục 6.2).

-- Tin nhắn tối đa 2.000 ký tự và không rỗng, trừ khi kèm thẻ sản phẩm hoặc đơn hàng.
ALTER TABLE messages
  ADD CONSTRAINT chk_messages_body_length CHECK (char_length(body) <= 2000),
  ADD CONSTRAINT chk_messages_not_empty CHECK (
    btrim(body) <> '' OR product_id IS NOT NULL OR order_id IS NOT NULL
  ),
  -- Mỗi tin kèm tối đa một thẻ: sản phẩm hoặc đơn hàng.
  ADD CONSTRAINT chk_messages_single_attachment CHECK (
    product_id IS NULL OR order_id IS NULL
  );

-- Sản phẩm đã từng đăng bán trước migration này được coi là đã báo cho người theo
-- dõi, để lần ẩn rồi mở bán lại sau này không gửi thông báo "sản phẩm mới".
UPDATE products
SET published_at = created_at
WHERE status IN ('ACTIVE', 'HIDDEN', 'BANNED');
