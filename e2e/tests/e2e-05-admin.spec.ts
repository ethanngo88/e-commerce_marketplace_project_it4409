import { expect, test } from '@playwright/test';
import { SEED, env } from '../support/env';
import {
  apiCall,
  apiLogin,
  loginAdminViaUi,
  mainContent,
  randomPassword,
  uniqueEmail,
} from '../support/helpers';

/**
 * E2E-05 – Quản trị:
 * Admin khóa một user → user đó không đăng nhập được;
 * Admin cấm một sản phẩm → sản phẩm biến mất khỏi tìm kiếm.
 *
 * User bị khóa được tạo mới mỗi lần chạy. Sản phẩm bị cấm là sản phẩm seed
 * "Đèn ngủ gỗ để bàn" (Bình Minh Tech); sau test được mở bán lại để lần chạy sau
 * và các kịch bản khác không bị ảnh hưởng.
 */
const PRODUCT_SLUG = 'den-ngu-go-de-ban';
const PRODUCT_NAME = 'Đèn ngủ gỗ để bàn';

test.afterAll(async ({ request }) => {
  // Admin gỡ cấm (chuyển HIDDEN), seller2 đăng bán lại.
  const adminToken = await apiLogin(request, env.adminEmail, env.adminPassword);
  const rows = await apiCall<Array<{ id: string; status: string }>>(
    request,
    'GET',
    `/admin/products?q=${encodeURIComponent(PRODUCT_NAME)}`,
    { token: adminToken },
  );
  const product = rows[0];
  if (!product || product.status === 'ACTIVE') {
    return;
  }
  if (product.status === 'BANNED') {
    await apiCall(request, 'PATCH', `/admin/products/${product.id}/status`, {
      token: adminToken,
      data: { status: 'HIDDEN' },
    });
  }
  const sellerToken = await apiLogin(request, SEED.seller2, env.userPassword);
  await apiCall(request, 'PATCH', `/seller/products/${product.id}/status`, {
    token: sellerToken,
    data: { status: 'ACTIVE' },
  });
});

test('E2E-05: admin bans a user and a product', async ({ page, browser, request }) => {
  const victimEmail = uniqueEmail('vipham');
  const victimPassword = randomPassword();
  await apiCall(request, 'POST', '/auth/register', {
    data: {
      email: victimEmail,
      password: victimPassword,
      fullName: 'Người Dùng Vi Phạm',
    },
  });

  await loginAdminViaUi(page);

  // Khóa user.
  await page.goto('/admin/users');
  await page.getByPlaceholder('Tìm theo email hoặc họ tên...').fill(victimEmail);
  await page.getByRole('button', { name: 'Tìm' }).click();
  const userRow = page.getByRole('row').filter({ hasText: victimEmail });
  await expect(userRow).toHaveCount(1);
  await userRow.getByRole('button', { name: 'Khóa' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByText(`Đã khóa tài khoản ${victimEmail}`)).toBeVisible();
  await expect(userRow.getByRole('button', { name: 'Mở khóa' })).toBeVisible();

  const victimContext = await browser.newContext();
  const victim = await victimContext.newPage();
  await victim.goto('/login');
  await victim.getByTestId('login-email-input').fill(victimEmail);
  await victim.getByTestId('login-password-input').fill(victimPassword);
  await victim.getByTestId('login-submit-button').click();
  await expect(victim.getByTestId('login-error')).toContainText('khóa');
  await expect(victim).toHaveURL(/\/login/);

  // Cấm sản phẩm: trước đó vẫn tìm thấy.
  await victim.goto(`/products?q=${encodeURIComponent(PRODUCT_NAME)}`);
  await expect(mainContent(victim).getByTestId(`product-card-${PRODUCT_SLUG}`)).toBeVisible();

  await page.goto('/admin/products');
  await page
    .getByPlaceholder('Tìm theo tên sản phẩm hoặc cửa hàng...')
    .fill(PRODUCT_NAME);
  await page
    .getByPlaceholder('Tìm theo tên sản phẩm hoặc cửa hàng...')
    .press('Enter');
  const productRow = page.getByRole('row').filter({ hasText: PRODUCT_NAME });
  await expect(productRow).toHaveCount(1);
  await productRow.getByRole('button', { name: 'Cấm bán' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#product-ban-reason').fill('Kiểm thử E2E: vi phạm chính sách');
  await dialog.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(dialog).toBeHidden();

  await victim.goto(`/products?q=${encodeURIComponent(PRODUCT_NAME)}`);
  await expect(mainContent(victim).getByTestId('catalog-empty-state')).toBeVisible();
  await expect(mainContent(victim).getByTestId(`product-card-${PRODUCT_SLUG}`)).toHaveCount(0);
  await victimContext.close();
});
