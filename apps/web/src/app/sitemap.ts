import type { MetadataRoute } from "next";
import { api } from "@/lib/api";
import { absoluteUrl } from "@/lib/site";
import type { CategoryTreeItem, ProductSummary } from "@/types/shop";

/** Số sản phẩm mới nhất đưa vào sitemap; đủ cho dữ liệu seed và bản demo. */
const PRODUCT_LIMIT = 100;

/**
 * `/sitemap.xml` cho các trang công khai. Khi API chưa chạy (ví dụ lúc build image
 * Docker) thì chỉ trả các route tĩnh, không làm hỏng trang.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/products"), changeFrequency: "daily", priority: 0.9 },
  ];

  try {
    const categories = await api.get<CategoryTreeItem[]>("/categories", {
      cache: "no-store",
    });
    for (const parent of categories) {
      for (const category of [parent, ...parent.children]) {
        entries.push({
          url: absoluteUrl(
            `/products?categorySlug=${encodeURIComponent(category.slug)}`,
          ),
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    }
  } catch {
    // Không có danh mục thì bỏ qua, sitemap vẫn hợp lệ.
  }

  try {
    const products = await api.getPage<ProductSummary>("/products", {
      query: { sort: "newest", limit: PRODUCT_LIMIT, page: 1 },
      cache: "no-store",
    });
    const stores = new Set<string>();
    for (const product of products.data) {
      entries.push({
        url: absoluteUrl(`/products/${product.slug}`),
        changeFrequency: "daily",
        priority: 0.8,
      });
      stores.add(product.store.slug);
    }
    for (const slug of stores) {
      entries.push({
        url: absoluteUrl(`/stores/${slug}`),
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
  } catch {
    // API sản phẩm chưa sẵn sàng: giữ các route tĩnh ở trên.
  }

  return entries;
}
