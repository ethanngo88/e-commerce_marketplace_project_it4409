"use client";

import { VoucherManager } from "@/components/dashboard/voucher-manager";

export default function AdminVouchersPage() {
  return (
    <VoucherManager
      endpoint="/admin/vouchers"
      title="Mã giảm giá của sàn"
      description="Mã áp cho cả đơn hàng, chia cho các cửa hàng theo giá trị; sàn chịu phần giảm và trả lại cho shop."
    />
  );
}
