import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { env, SEED } from '../support/env';
import { loginAdminViaUi, loginViaUi } from '../support/helpers';

/**
 * E2E-10: khả năng truy cập. Quét các trang chính bằng axe theo WCAG 2.2 mức A và AA:
 * tên cho nút, liên kết và ô nhập, độ tương phản, cỡ vùng chạm... Công cụ chỉ bắt được một
 * phần vấn đề; thao tác bằng bàn phím vẫn phải kiểm tra thủ công (doc 08 mục 7).
 */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectAccessible(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('main')).toBeVisible();
  await page.waitForLoadState('networkidle');

  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = violations.flatMap(({ id, nodes }) =>
    nodes.map((node) => `${id}: ${node.target.join(' ')}`),
  );
  expect(summary, path).toEqual([]);
}

async function expectAllAccessible(page: Page, paths: string[]): Promise<void> {
  for (const path of paths) {
    await test.step(path, () => expectAccessible(page, path));
  }
}

for (const [label, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`E2E-10 (${label})`, () => {
    test.use({ viewport });

    test('guest and customer pages meet WCAG 2.2 AA', async ({ page }) => {
      await expectAllAccessible(page, [
        '/',
        '/products',
        '/products/ao-thun-cotton-basic',
        '/stores/an-fashion',
        '/login',
        '/register',
      ]);
      await loginViaUi(page, SEED.customer, env.userPassword);
      await expectAllAccessible(page, ['/cart', '/orders', '/account', '/messages']);
    });

    test('seller pages meet WCAG 2.2 AA', async ({ page }) => {
      await loginViaUi(page, SEED.seller1, env.userPassword, '/seller');
      await expectAllAccessible(page, [
        '/seller',
        '/seller/products',
        '/seller/products/new',
        '/seller/inventory',
        '/seller/orders',
        '/seller/vouchers',
      ]);
    });

    test('admin pages meet WCAG 2.2 AA', async ({ page }) => {
      await loginAdminViaUi(page);
      await expectAllAccessible(page, [
        '/admin',
        '/admin/users',
        '/admin/products',
        '/admin/orders',
        '/admin/payments',
        '/admin/reports',
      ]);
    });
  });
}
