import type { SellerProductDetail } from "@/types/seller";

export interface ProductEditorProps {
  product: SellerProductDetail;
  /** Sản phẩm bị cấm bán thì chỉ được xem. */
  readOnly: boolean;
  /** Đã lưu một thay đổi: tải lại sản phẩm và báo kết quả. */
  onSaved: (text: string) => void;
  onError: (text: string) => void;
}
