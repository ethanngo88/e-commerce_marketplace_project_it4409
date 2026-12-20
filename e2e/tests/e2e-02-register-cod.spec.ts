import { expect, test } from '@playwright/test';
import { mainContent, randomPassword, uniqueEmail } from '../support/helpers';

/**
 * E2E-02 – Đăng ký và mua hàng COD:
 * đăng ký → thêm địa chỉ → thêm 2 sản phẩm của 2 store vào giỏ → checkout COD
 * → thấy đơn trong lịch sử với 2 phần đơn → hủy một kiện, số tiền phải trả giảm đúng
 * bằng kiện đó và không có khoản hoàn tiền nào (khách chưa trả gì).
 * Sản phẩm seed: "Áo thun cotton basic" (An Fashion) và "Sạc nhanh 20W USB-C" (Bình Minh Tech).
 */
test('E2E-02: a new customer registers and checks out a two-store cart with COD', async ({
  page,
}) => {
  const email = uniqueEmail('khach');
  const password = randomPassword();

  await page.goto('/register');
  await page.getByTestId('register-fullname-input').fill('Nguyễn Thị E2E');
  await page.getByTestId('register-email-input').fill(email);
  await page.getByTestId('register-password-input').fill(password);
  await page.getByTestId('register-confirm-password-input').fill(password);
  await page.getByTestId('register-submit-button').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('header-user-menu-trigger')).toBeVisible();

  // Thêm địa chỉ trong trang tài khoản.
  await page.goto('/account/addresses');
  await page.getByTestId('addresses-add-button').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Họ tên người nhận').fill('Nguyễn Thị E2E');
  await dialog.getByPlaceholder('Số điện thoại (10 số)').fill('0912345678');
  await dialog.getByPlaceholder('Tỉnh / Thành phố').fill('Hà Nội');
  await dialog.getByPlaceholder('Quận / Huyện').fill('Hai Bà Trưng');
  await dialog.getByPlaceholder('Phường / Xã').fill('Bách Khoa');
  await dialog.getByPlaceholder('Số nhà, tên đường').fill('1 Đại Cồ Việt');
  await dialog.getByRole('button', { name: 'Lưu địa chỉ' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('1 Đại Cồ Việt')).toBeVisible();

  // Hai sản phẩm của hai store khác nhau.
  for (const slug of ['ao-thun-cotton-basic', 'sac-nhanh-20w-usb-c']) {
    await page.goto(`/products/${slug}`);
    await mainContent(page).getByTestId('add-to-cart-button').click();
    await expect(mainContent(page).getByTestId('product-cart-feedback')).toContainText(
      'Đã thêm',
    );
  }
  await expect(page.getByTestId('header-cart-badge')).toHaveText('2');

  await page.goto('/cart');
  await expect(page.getByTestId('cart-store-group-an-fashion')).toBeVisible();
  await expect(page.getByTestId('cart-store-group-binh-minh-tech')).toBeVisible();
  await page.getByTestId('cart-select-all').check();
  await page.getByTestId('cart-checkout-button').click();

  await expect(page).toHaveURL(/\/checkout\?items=/);
  await page.getByTestId('checkout-payment-cod').click();
  // Tổng = 149.000 + 189.000 + 2 × 30.000 phí ship mỗi phần đơn.
  await expect(page.getByTestId('checkout-total-amount')).toContainText('398.000');
  await page.getByTestId('checkout-submit-button').click();

  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  const title = await page.getByTestId('order-detail-code').innerText();
  const code = title.replace('Đơn hàng', '').trim();
  expect(code).not.toBe('');
  await expect(page.locator('[data-testid^="seller-order-card-"]')).toHaveCount(2);

  // Hủy kiện đầu tiên (149.000 hoặc 189.000, cộng 30.000 ship): còn trả đúng kiện kia.
  const first = page.locator('[data-testid^="seller-order-card-"]').first();
  const firstTotal = (await first.innerText()).includes('149.000') ? 179_000 : 219_000;
  await first.locator('[data-testid^="cancel-seller-order-"]').click();
  await page.getByTestId('confirm-cancel-order-button').click();
  await expect(first).toContainText('Kiện hàng này đã bị hủy');
  await expect(page.getByTestId('order-cod-due')).toContainText(
    (398_000 - firstTotal).toLocaleString('vi-VN'),
  );
  await expect(page.getByTestId('order-refund')).toHaveCount(0);

  await page.goto('/orders');
  await expect(page.getByTestId(`order-card-${code}`)).toBeVisible();
  await expect(page.getByTestId('header-cart-badge')).toHaveCount(0);
});
