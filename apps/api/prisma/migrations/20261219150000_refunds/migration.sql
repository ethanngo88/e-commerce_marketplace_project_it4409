-- CreateEnum
CREATE TYPE "refund_method" AS ENUM ('VNPAY', 'MANUAL');

-- CreateEnum
CREATE TYPE "refund_status" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_id" UUID NOT NULL,
    "admin_id" UUID,
    "method" "refund_method" NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "refund_status" NOT NULL DEFAULT 'PENDING',
    "provider_txn_id" VARCHAR(255),
    "response_code" VARCHAR(10),
    "message" VARCHAR(500),
    "note" VARCHAR(500),
    "provider_payload" JSONB,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "refunds_payment_id_created_at_idx" ON "refunds"("payment_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: ràng buộc Prisma schema chưa mô tả được (doc 04 mục 6.2).
ALTER TABLE refunds
  ADD CONSTRAINT chk_refunds_amount CHECK (amount > 0);

-- Mỗi payment chỉ có tối đa một yêu cầu hoàn chưa rõ kết quả: chưa kết luận lần trước
-- thì không được gửi lần mới, tránh hoàn hai lần.
CREATE UNIQUE INDEX refunds_one_pending_per_payment_key
  ON refunds (payment_id) WHERE status = 'PENDING';

-- Các payment đã được Admin xác nhận hoàn tay trước đây: ghi lại thành một lần hoàn, để
-- hệ thống biết số tiền đó đã trả cho khách.
INSERT INTO refunds (payment_id, method, amount, status, note, completed_at, created_at, updated_at)
SELECT p.id, 'MANUAL',
       COALESCE(NULLIF(LEAST(c.cancelled_total, p.amount), 0), p.amount),
       'SUCCEEDED',
       LEFT(p.provider_payload->>'refundNote', 500),
       p.updated_at, p.updated_at, p.updated_at
FROM payments p
LEFT JOIN LATERAL (
  SELECT SUM(so.total)::int AS cancelled_total
  FROM seller_orders so
  WHERE so.order_id = p.order_id AND so.status = 'CANCELLED'
) c ON true
WHERE p.status = 'REFUNDED' AND p.amount > 0;

-- RLS cho bảng mới (doc 04 mục 6.4).
ALTER TABLE "refunds" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE refunds FROM %I', api_role);
    END IF;
  END LOOP;
END
$$;
