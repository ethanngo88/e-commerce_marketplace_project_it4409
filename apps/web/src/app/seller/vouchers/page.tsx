"use client";

import { VoucherManager } from "@/components/dashboard/voucher-manager";

export default function SellerVouchersPage() {
  return (
    <VoucherManager
      endpoint="/seller/vouchers"
      title="Mã giảm giá của shop"
      description="Mã chỉ giảm cho sản phẩm và phí vận chuyển của cửa hàng bạn; shop chịu phần giảm."
    />
  );
}
