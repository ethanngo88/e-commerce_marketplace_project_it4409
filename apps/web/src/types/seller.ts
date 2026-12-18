import type {
  DailyRevenuePoint,
  PaymentMethod,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
} from "@/types/admin";

export type {
  DailyRevenuePoint,
  PaymentMethod,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
};

export interface SellerDto {
  id: string;
  userId: string;
  businessName: string;
  phone: string;
  taxCode: string | null;
  status: SellerStatus;
  rejectionReason: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoreDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SellerWithStore {
  seller: SellerDto;
  store: StoreDto;
}

export interface RegisterSellerInput {
  businessName: string;
  phone: string;
  taxCode?: string;
  storeName: string;
  storeDescription?: string;
}

export interface UpdateSellerProfileInput {
  businessName?: string;
  phone?: string;
  taxCode?: string | null;
  storeName?: string;
  storeDescription?: string | null;
}

export interface UpdateStoreInput {
  name?: string;
  description?: string | null;
}

export interface SellerStatsOverview {
  revenue: number;
  orderCount: number;
  pendingOrderCount: number;
  productCount: number;
  lowStockCount: number;
  followerCount: number;
}

export interface SellerTopProduct {
  productId: string;
  name: string;
  quantitySold: number;
  revenue: number;
}

export interface CategoryItem {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  sortOrder: number;
}

export interface CategoryTreeItem extends CategoryItem {
  children: CategoryItem[];
}

export interface ProductImageItem {
  id: string;
  url: string;
  sortOrder: number;
}

export interface SellerProductVariant {
  id: string;
  sku: string;
  name: string;
  attributes: Record<string, unknown>;
  price: number;
  stock: number;
  isActive: boolean;
}

export interface SellerProductSummary {
  id: string;
  name: string;
  slug: string;
  thumbnailUrl: string | null;
  minPrice: number;
  ratingAvg: number;
  ratingCount: number;
  soldCount: number;
  store: { name: string; slug: string };
  status: ProductStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SellerProductDetail extends SellerProductSummary {
  description: string | null;
  category: { id: string; name: string; slug: string };
  images: ProductImageItem[];
  variants: SellerProductVariant[];
}

export interface SellerInventoryItem {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  quantity: number;
  lowStockThreshold: number;
}

export interface SellerInventoryUpdateResponse {
  variantId: string;
  quantity: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export interface SellerOrderItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface SellerOrder {
  id: string;
  code: string;
  orderCode: string;
  status: SellerOrderStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  shippingFee: number;
  /** Giảm từ mã của shop (shop chịu). */
  shopDiscount: number;
  /** Giảm từ mã của sàn (sàn trả lại cho shop). */
  platformDiscount: number;
  /** Khách trả cho phần đơn. */
  total: number;
  shopVoucherCode: string | null;
  shipping: {
    name: string;
    phone: string;
    address: string;
  };
  note: string | null;
  cancelReason: string | null;
  confirmedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  store: { id: string; name: string; slug: string };
  items: SellerOrderItem[];
}
