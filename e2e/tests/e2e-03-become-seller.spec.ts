import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  PNG_1X1,
  loginAdminViaUi,
  mainContent,
  randomPassword,
  uniqueEmail,
  uniqueSuffix,
} from '../support/helpers';

/**
 * E2E-03 – Trở thành người bán:
 * customer gửi hồ sơ → Admin duyệt → Seller tạo sản phẩm kèm ảnh → sản phẩm
 * tìm thấy được ở trang công khai.
 *
 * Upload ảnh cần Cloudinary. Môi trường chưa cấu hình Cloudinary (API trả 503)
 * thì phần ảnh + đăng bán được đánh dấu skip kèm lý do, phần còn lại vẫn chạy.
 */
test.describe.configure({ mode: 'serial' });

test.describe('E2E-03: become a seller', () => {
  const suffix = uniqueSuffix();
  const storeName = `Cửa hàng E2E ${suffix}`;
  const productName = `Hộp cơm giữ nhiệt E2E ${suffix}`;
  let sellerPage: Page;
  let productUrl: string;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    sellerPage = await (await browser.newContext()).newPage();
  });

  test.afterAll(async () => {
    await sellerPage?.context().close();
  });

  test('customer applies, admin approves, seller creates a draft product', async ({
    browser,
  }) => {
    const page = sellerPage;
    const password = randomPassword();

    await page.goto('/register?redirect=/seller/register');
    await page.getByTestId('register-fullname-input').fill('Trần Văn Bán Hàng');
    await page.getByTestId('register-email-input').fill(uniqueEmail('seller'));
    await page.getByTestId('register-password-input').fill(password);
    await page.getByTestId('register-confirm-password-input').fill(password);
    await page.getByTestId('register-submit-button').click();
    await expect(page).toHaveURL(/\/seller\/register$/);

    await page.getByLabel('Tên doanh nghiệp', { exact: false }).fill(
      `Hộ kinh doanh ${storeName}`,
    );
    await page.locator('#seller-phone').fill('0987654321');
    await page.locator('#seller-store-name').fill(storeName);
    await page.getByTestId('seller-register-submit').click();
    await expect(page.getByTestId('seller-status-pending')).toBeVisible();

    // Admin duyệt hồ sơ ở một trình duyệt khác.
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await loginAdminViaUi(admin);
    await admin.goto('/admin/sellers');
    await admin.getByPlaceholder('Tìm cửa hàng, email...').fill(storeName);
    await admin.getByPlaceholder('Tìm cửa hàng, email...').press('Enter');
    const row = admin.getByRole('row').filter({ hasText: storeName });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: 'Duyệt' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click();
    await expect(admin.getByRole('dialog')).toBeHidden();
    await expect(row.getByRole('button', { name: 'Duyệt' })).toHaveCount(0);
    await adminContext.close();

    // Seller thấy hồ sơ đã duyệt và vào Seller Center.
    await page.reload();
    await expect(page.getByTestId('seller-status-approved')).toBeVisible();
    await page.getByTestId('enter-seller-center-btn').click();
    await expect(page).toHaveURL(/\/seller$/);

    await page.goto('/seller/products/new');
    await page.getByTestId('product-name-input').fill(productName);
    await page
      .getByTestId('product-description-input')
      .fill('Hộp cơm 3 ngăn, giữ nhiệt 6 tiếng.');
    await page
      .getByTestId('product-category-select')
      .selectOption({ label: 'Nhà cửa & Đời sống › Đồ dùng nhà bếp' });
    await page.getByTestId('variant-sku-0').fill(`HCGN-${suffix}`.toUpperCase());
    await page.getByTestId('variant-name-0').fill('Xanh');
    await page.getByTestId('variant-price-0').fill('259000');
    await page.getByTestId('variant-stock-0').fill('15');
    await page.getByTestId('create-product-submit').click();

    await expect(page).toHaveURL(/\/seller\/products\/[0-9a-f-]{36}/);
    productUrl = page.url();
    await expect(page.getByText('DRAFT').or(page.getByText('Bản nháp')).first()).toBeVisible();
  });

  test('seller uploads an image, publishes, and the product is public', async () => {
    const page = sellerPage;
    test.skip(!productUrl, 'Bước tạo sản phẩm chưa chạy được');
    await page.goto(productUrl);

    await page.getByTestId('product-image-upload-input').setInputFiles({
      name: 'hop-com.png',
      mimeType: 'image/png',
      buffer: PNG_1X1,
    });

    const notice = page.getByTestId('cloudinary-unavailable-notice');
    const uploaded = page.locator('img[src*="res.cloudinary.com"]').first();
    await expect(notice.or(uploaded)).toBeVisible({ timeout: 30_000 });
    test.skip(
      await notice.isVisible(),
      'Cloudinary chưa được cấu hình (API trả 503): điền CLOUDINARY_* vào apps/api/.env để chạy bước upload ảnh và đăng bán.',
    );

    await page.getByTestId('publish-product-btn').click();
    // Nút "Ẩn sản phẩm" chỉ hiện khi sản phẩm đã ACTIVE. Không dò chữ "Hoạt động":
    // badge của từng biến thể đang bật cũng hiện chữ đó, kể cả khi sản phẩm còn nháp.
    await expect(page.getByText('Đã đăng bán sản phẩm công khai.')).toBeVisible();
    await expect(page.getByTestId('hide-product-btn')).toBeVisible();
    await expect(page.getByTestId('publish-product-btn')).toHaveCount(0);

    const guest = await (await page.context().browser()!.newContext()).newPage();
    await guest.goto(`/products?q=${encodeURIComponent(productName)}`);
    const grid = mainContent(guest).getByTestId('catalog-product-grid');
    await expect(grid.getByText(productName)).toBeVisible();
    await guest.context().close();
  });
});
