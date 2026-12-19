import { devices, expect, test, type Page } from '@playwright/test';
import { env, SEED } from '../support/env';
import { apiCall, apiLogin, loginViaUi } from '../support/helpers';

/**
 * E2E-09: giao diện mobile. Khổ 360px là khổ nhỏ nhất nhóm cam kết hỗ trợ; trang rộng hơn
 * màn hình thì trình duyệt phải cuộn ngang và header bị lệch khỏi nội dung.
 */
test.use({
  ...devices['Pixel 5'],
  viewport: { width: 360, height: 740 },
});

async function expectNoHorizontalScroll(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('main')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `${path} rộng hơn màn hình`).toBeLessThanOrEqual(clientWidth);
}

test('E2E-09: customer buys from a phone without horizontal scrolling', async ({
  page,
  request,
}) => {
  const token = await apiLogin(request, SEED.customer, env.userPassword);
  await apiCall(request, 'DELETE', '/cart', { token });
  await loginViaUi(page, SEED.customer, env.userPassword);

  for (const path of ['/', '/products', '/account', '/orders', '/messages']) {
    await expectNoHorizontalScroll(page, path);
  }

  // Khung thông báo nằm trọn trong màn hình.
  await page.getByRole('button', { name: 'Thông báo' }).click();
  const panel = page.locator('header').getByText('Đọc tất cả').locator('xpath=ancestor::div[2]');
  const box = await panel.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(360);

  // Mua hàng bằng thanh dính dưới màn hình.
  await expectNoHorizontalScroll(page, '/products/ao-thun-cotton-basic');
  // Tìm trong <main>: trang có stream đôi khi để lại một bản HTML ẩn ngoài <main>.
  const main = page.locator('main');
  const addToCart = main.getByTestId('product-mobile-add-to-cart-button');
  await expect(addToCart).toBeInViewport({ ratio: 1 });
  await addToCart.tap();
  await expect(main.getByRole('status').filter({ visible: true })).toContainText('giỏ hàng');
  await expect(addToCart).toBeInViewport({ ratio: 1 });

  await expectNoHorizontalScroll(page, '/cart');
  await page.getByTestId('cart-select-all').check();
  await page.getByTestId('cart-mobile-checkout-button').tap();
  await expect(page).toHaveURL(/\/checkout\?items=/);

  const submit = page.getByTestId('checkout-mobile-submit-button');
  await expect(submit).toBeInViewport({ ratio: 1 });
  await submit.tap();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
});

test('E2E-09: seller handles orders from a phone', async ({ page }) => {
  await loginViaUi(page, SEED.seller1, env.userPassword, '/seller');
  for (const path of ['/seller/products', '/seller/inventory', '/seller/orders']) {
    await expectNoHorizontalScroll(page, path);
  }
  // Nút thao tác của dòng đầu thấy được ngay, không phải vuốt ngang bảng.
  const details = page.getByRole('row').getByRole('link', { name: 'Chi tiết' }).first();
  await details.scrollIntoViewIfNeeded();
  await expect(details).toBeInViewport({ ratio: 1 });
});
