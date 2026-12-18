import { expect, test } from '@playwright/test';

/**
 * E2E-01 – Guest duyệt sản phẩm:
 * trang chủ → tìm kiếm → lọc theo danh mục và giá → mở chi tiết sản phẩm.
 * Dùng sản phẩm seed của An Fashion (seller1): "Áo thun cotton basic" 149.000đ
 * và "Áo thun oversize cổ tròn" 189.000đ, cùng danh mục "Áo nam".
 */
test('E2E-01: guest searches, filters and opens a product', async ({ page }) => {
  const home = await page.goto('/');
  expect(home?.status()).toBe(200);
  // Header bảo mật của frontend (T-32): chống nhúng iframe.
  expect(home?.headers()['x-frame-options']).toBe('DENY');

  await expect(page.getByTestId('home-categories')).toBeVisible();
  await expect(page.getByTestId('home-latest-products')).toBeVisible();
  await expect(page.getByTestId('header-login-link')).toBeVisible();
  // Carousel banner (4 banner mặc định do migration admin_tools thêm): đợi hydrate,
  // tạm dừng tự chuyển để kết quả không phụ thuộc thời gian, rồi chuyển slide bằng nút.
  const promo = page.getByTestId('home-promo-banner');
  await expect(promo).toHaveAttribute('data-ready', 'true');
  await page.getByTestId('home-promo-toggle').click();
  await expect(page.getByTestId('home-promo-toggle')).toHaveAttribute(
    'aria-label',
    'Tiếp tục tự chuyển banner',
  );
  await page.getByTestId('home-promo-dot-0').click();
  await expect(page.getByTestId('home-promo-slide-0')).toHaveAttribute('data-active', 'true');
  await expect(page.getByTestId('home-promo-cta-0')).toHaveAttribute(
    'href',
    '/products?categorySlug=dien-thoai-phu-kien',
  );
  await page.getByTestId('home-promo-next').click();
  await expect(page.getByTestId('home-promo-slide-1')).toHaveAttribute('data-active', 'true');
  await expect(page.getByTestId('home-promo-slide-0')).toHaveAttribute('aria-hidden', 'true');

  // Tìm không dấu.
  await page.getByTestId('header-search-input').fill('ao thun');
  await page.getByTestId('header-search-submit').click();
  await expect(page).toHaveURL(/\/products\?.*q=ao(\+|%20)thun/);
  const grid = page.getByTestId('catalog-product-grid');
  await expect(grid.getByTestId('product-card-ao-thun-cotton-basic')).toBeVisible();
  await expect(grid.getByTestId('product-card-ao-thun-oversize-co-tron')).toBeVisible();

  // Lọc danh mục con "Áo nam".
  await page.getByTestId('filter-category-ao-nam').click();
  await expect(page).toHaveURL(/categorySlug=ao-nam/);
  await expect(grid.getByTestId('product-card-ao-thun-nu-croptop')).toHaveCount(0);

  // Lọc giá 100.000đ – 160.000đ: chỉ còn áo 149.000đ.
  await page.getByTestId('filter-min-price').fill('100000');
  await page.getByTestId('filter-max-price').fill('160000');
  await page.getByTestId('filter-price-apply').click();
  await expect(page).toHaveURL(/minPrice=100000/);
  await expect(page).toHaveURL(/maxPrice=160000/);
  await expect(grid.getByTestId('product-card-ao-thun-cotton-basic')).toBeVisible();
  await expect(grid.getByTestId('product-card-ao-thun-oversize-co-tron')).toHaveCount(0);

  await grid.getByTestId('product-card-ao-thun-cotton-basic').click();
  await expect(page).toHaveURL(/\/products\/ao-thun-cotton-basic$/);
  await expect(page.getByTestId('product-detail-title')).toHaveText(
    'Áo thun cotton basic',
  );
  await expect(page.getByTestId('product-detail-price')).toContainText('149.000');
  await expect(page.getByTestId('add-to-cart-button')).toBeEnabled();
  await expect(page.getByTestId('visit-store-link')).toBeVisible();
});
