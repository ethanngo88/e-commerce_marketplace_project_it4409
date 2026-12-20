import { expect, test } from '@playwright/test';
import { SEED, env } from '../support/env';
import {
  apiLogin,
  loginViaUi,
  mainContent,
  openNotification,
  placeCodOrder,
  uniqueSuffix,
} from '../support/helpers';

/**
 * E2E-04 – Xử lý đơn và đánh giá:
 * Seller mở đơn từ thông báo → xác nhận → giao → đã giao → Customer mở đơn từ thông báo
 * → xác nhận nhận hàng → viết review → review hiển thị ở trang sản phẩm.
 * Đơn COD được tạo sẵn qua API (customer@example.com mua "Tai nghe nhét tai có dây"
 * của Bình Minh Tech) để kịch bản bắt đầu đúng từ bước của seller.
 */
const PRODUCT_SLUG = 'tai-nghe-nhet-tai-co-day';

test('E2E-04: seller fulfils an order, customer confirms and reviews it', async ({
  browser,
  request,
}) => {
  const customerToken = await apiLogin(request, SEED.customer, env.userPassword);
  const order = await placeCodOrder(request, customerToken, PRODUCT_SLUG);
  const comment = `Tai nghe nghe rõ, giao nhanh. Mã kiểm thử ${uniqueSuffix()}`;

  // Seller (seller2) xử lý đơn trong Seller Center.
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await loginViaUi(seller, SEED.seller2, env.userPassword, '/seller');
  const code = order.sellerOrderCode;
  await openNotification(seller, `Bạn có đơn hàng mới #${code}`);
  await expect(seller).toHaveURL(new RegExp(`/seller/orders/${order.sellerOrderId}$`));
  await expect(seller.getByRole('main')).toContainText(code);

  await seller.goto('/seller/orders');
  for (const action of ['confirm', 'ship', 'deliver']) {
    const button = seller.getByTestId(`${action}-order-${code}`);
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveCount(0);
  }
  await sellerContext.close();

  // Customer xác nhận đã nhận và viết review.
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  await loginViaUi(customer, SEED.customer, env.userPassword);
  await openNotification(customer, `Cập nhật đơn hàng #${code}`);
  await expect(customer).toHaveURL(
    new RegExp(`/orders/${order.orderId}#kien-${order.sellerOrderId}$`),
  );
  await expect(customer.getByTestId(`seller-order-card-${code}`)).toBeInViewport();

  await customer.getByTestId(`confirm-received-${order.sellerOrderId}`).click();
  await expect(
    customer.getByTestId(`confirm-received-${order.sellerOrderId}`),
  ).toHaveCount(0);

  await customer.getByTestId(`write-review-${order.orderItemId}`).click();
  await customer.getByTestId('review-star-5').click();
  await customer.getByTestId('review-comment-input').fill(comment);
  await customer.getByTestId('review-submit-button').click();
  await expect(customer.getByRole('dialog')).toBeHidden();

  await customer.goto(`/products/${PRODUCT_SLUG}`);
  await expect(mainContent(customer).getByTestId('product-reviews-list')).toContainText(comment);
  await customerContext.close();
});
