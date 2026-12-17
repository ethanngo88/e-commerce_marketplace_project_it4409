import { expect, test } from '@playwright/test';
import {
  apiCall,
  loginAdminViaUi,
  loginViaUi,
  randomPassword,
  uniqueEmail,
  uniqueSuffix,
} from '../support/helpers';

interface ProductDetail {
  variants: Array<{ id: string; stock: number; isActive?: boolean }>;
}

/**
 * E2E-06 – Mã giảm giá:
 * Admin tạo mã của sàn trong trang quản lý → khách mới đặt giỏ 2 cửa hàng, áp mã của
 * shop (BINHMINH5, có sẵn từ seed) và tự nhập mã của sàn vừa tạo → tổng tiền đã trừ
 * giảm giá → đặt COD → chi tiết đơn hiện các dòng giảm giá.
 *
 * Sản phẩm seed: "Áo thun cotton basic" 149.000 (An Fashion) và "Sạc nhanh 20W USB-C"
 * 189.000 (Bình Minh Tech), phí ship 30.000 mỗi cửa hàng: tổng trước giảm 398.000.
 * Mỗi lần chạy dùng khách và mã mới, nên chạy lại nhiều lần trên cùng database được.
 */
test('E2E-06: admin creates a platform voucher and a new customer checks out with shop and platform vouchers', async ({
  browser,
  page,
  request,
}) => {
  const voucherCode = `E2E${uniqueSuffix()}`.toUpperCase().slice(0, 20);

  // 1. Admin tạo mã của sàn: giảm cố định 25.000, mọi đơn hàng.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await loginAdminViaUi(adminPage);
  await adminPage.goto('/admin/vouchers');
  await adminPage.getByTestId('voucher-create-button').click();
  const form = adminPage.getByRole('dialog');
  await form.getByTestId('voucher-form-code').fill(voucherCode);
  await form.getByTestId('voucher-form-name').fill('Mã E2E giảm 25K');
  await form.getByTestId('voucher-form-type').selectOption('FIXED_AMOUNT');
  await form.getByTestId('voucher-form-value').fill('25000');
  await adminPage.getByRole('button', { name: 'Lưu' }).click();
  await expect(adminPage.getByRole('status')).toContainText(`Đã tạo mã ${voucherCode}`);
  await expect(adminPage.getByRole('row').filter({ hasText: voucherCode })).toContainText(
    'Đang diễn ra',
  );
  await adminContext.close();

  // 2. Khách mới có địa chỉ và giỏ 2 cửa hàng (chuẩn bị qua API cho nhanh).
  const email = uniqueEmail('voucher');
  const password = randomPassword();
  const { accessToken: token } = await apiCall<{ accessToken: string }>(
    request,
    'POST',
    '/auth/register',
    { data: { email, password, fullName: 'Khách Voucher E2E' } },
  );
  await apiCall(request, 'POST', '/users/me/addresses', {
    token,
    data: {
      recipientName: 'Khách Voucher E2E',
      phone: '0912345679',
      province: 'Hà Nội',
      district: 'Hai Bà Trưng',
      ward: 'Bách Khoa',
      street: '1 Đại Cồ Việt',
      isDefault: true,
    },
  });
  for (const slug of ['ao-thun-cotton-basic', 'sac-nhanh-20w-usb-c']) {
    const product = await apiCall<ProductDetail>(request, 'GET', `/products/${slug}`);
    const variant = product.variants.find((v) => v.isActive !== false && v.stock > 0);
    if (!variant) {
      throw new Error(`Sản phẩm ${slug} đã hết hàng, hãy seed lại database`);
    }
    await apiCall(request, 'POST', '/cart/items', {
      token,
      data: { variantId: variant.id, quantity: 1 },
    });
  }

  // 3. Thanh toán: chưa áp mã thì tổng là 398.000.
  await loginViaUi(page, email, password, '/cart');
  await page.goto('/cart');
  await page.getByTestId('cart-select-all').check();
  await page.getByTestId('cart-checkout-button').click();
  await expect(page).toHaveURL(/\/checkout\?items=/);
  await expect(page.getByTestId('checkout-total-amount')).toContainText('398.000');

  // Mã của An Fashion cần đơn từ 150.000: tạm tính 149.000 nên chưa chọn được.
  await expect(page.getByTestId('voucher-option-ANFASHION20K')).toBeDisabled();

  // Mã không tồn tại: báo lỗi ngay dưới ô nhập, tổng tiền giữ nguyên.
  await page.getByTestId('voucher-input-platform').fill('khongtontai1');
  await page.getByTestId('voucher-apply-platform').click();
  await expect(page.getByTestId('voucher-error-platform')).toContainText('KHONGTONTAI1');
  await expect(page.getByTestId('checkout-total-amount')).toContainText('398.000');

  // Mã của shop Bình Minh Tech: giảm 5% của 189.000 = 9.450.
  await page.getByTestId('voucher-option-BINHMINH5').click();
  await expect(page.getByTestId('voucher-applied-binh-minh-tech')).toContainText('BINHMINH5');
  await expect(page.getByTestId('checkout-shop-discount')).toContainText('9.450');

  // Mã của sàn vừa tạo, khách tự gõ (chữ thường cũng được): giảm 25.000.
  await page.getByTestId('voucher-input-platform').fill(voucherCode.toLowerCase());
  await page.getByTestId('voucher-apply-platform').click();
  await expect(page.getByTestId('voucher-applied-platform')).toContainText(voucherCode);
  await expect(page.getByTestId('checkout-platform-discount')).toContainText('25.000');
  await expect(page.getByTestId('voucher-error-platform')).toHaveCount(0);
  // 398.000 − 9.450 − 25.000
  await expect(page.getByTestId('checkout-total-amount')).toContainText('363.550');

  // 4. Đặt COD: chi tiết đơn giữ đúng các khoản giảm.
  await page.getByTestId('checkout-payment-cod').click();
  await page.getByTestId('checkout-submit-button').click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('order-shop-discount')).toContainText('9.450');
  await expect(page.getByTestId('order-platform-discount')).toContainText('25.000');
  await expect(page.getByText('363.550').first()).toBeVisible();
});
