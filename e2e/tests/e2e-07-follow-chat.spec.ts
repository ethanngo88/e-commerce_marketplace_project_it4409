import { expect, test } from '@playwright/test';
import { env, SEED } from '../support/env';
import {
  apiCall,
  loginViaUi,
  mainContent,
  randomPassword,
  uniqueEmail,
  uniqueSuffix,
} from '../support/helpers';

/**
 * E2E-07 – Theo dõi shop và chat với shop:
 * Khách mới theo dõi An Fashion → mở chat từ trang sản phẩm, tin đầu kèm thẻ sản phẩm
 * → seller1 thấy tin trong hộp thư Seller Center và trả lời → khách nhận câu trả lời
 * nhờ polling, không tải lại trang → khách bỏ theo dõi ở trang "Shop đang theo dõi".
 *
 * Mỗi lần chạy dùng một khách mới, nên chạy lại nhiều lần trên cùng database được.
 */
test('E2E-07: a customer follows a shop and chats with it about a product', async ({
  browser,
  page,
  request,
}) => {
  const customerName = `Khách Chat ${uniqueSuffix()}`;
  const email = uniqueEmail('chat');
  const password = randomPassword();
  await apiCall(request, 'POST', '/auth/register', {
    data: { email, password, fullName: customerName },
  });

  // 1. Theo dõi shop từ trang cửa hàng.
  await loginViaUi(page, email, password, '/stores/an-fashion');
  const followButton = mainContent(page).getByTestId('follow-store-button');
  await expect(followButton).toHaveText('Theo dõi');
  await followButton.click();
  await expect(followButton).toHaveText('Đang theo dõi');
  await expect(followButton).toHaveAttribute('aria-pressed', 'true');

  // 2. Hỏi shop từ trang sản phẩm: tin đầu tiên kèm thẻ sản phẩm.
  await page.goto('/products/ao-thun-cotton-basic');
  await expect(mainContent(page).getByTestId('follow-store-button')).toHaveText('Đang theo dõi');
  await mainContent(page).getByTestId('start-chat-button').click();
  await expect(page).toHaveURL(/\/messages\?c=.+&product=ao-thun-cotton-basic/);
  await expect(page.getByTestId('chat-product-card')).toContainText('Áo thun cotton basic');

  const question = 'Shop ơi, áo này còn size L không ạ?';
  await page.getByTestId('chat-input').fill(question);
  await page.getByTestId('chat-send-button').click();
  const myMessage = page.getByTestId('chat-message').filter({ hasText: question });
  await expect(myMessage).toHaveAttribute('data-mine', 'true');
  await expect(myMessage.getByTestId('chat-product-card')).toBeVisible();
  // Đã gửi thì bỏ thẻ chờ gửi khỏi URL.
  await expect(page).not.toHaveURL(/product=/);

  // 3. Seller trả lời trong hộp thư Seller Center.
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await loginViaUi(seller, SEED.seller1, env.userPassword, '/seller/messages');
  const conversation = seller
    .getByTestId('chat-conversation-item')
    .filter({ hasText: customerName });
  await expect(conversation).toContainText(question);
  await expect(conversation.getByTestId('chat-conversation-unread')).toHaveText('1');
  await conversation.click();

  const incoming = seller.getByTestId('chat-message').filter({ hasText: question });
  await expect(incoming).toHaveAttribute('data-mine', 'false');
  await expect(incoming.getByTestId('chat-product-card')).toContainText(
    'Áo thun cotton basic',
  );
  const reply = 'Dạ còn size L bạn nhé!';
  await seller.getByTestId('chat-input').fill(reply);
  await seller.getByTestId('chat-input').press('Enter');
  await expect(seller.getByTestId('chat-message').filter({ hasText: reply })).toHaveAttribute(
    'data-mine',
    'true',
  );
  await sellerContext.close();

  // 4. Khách nhận câu trả lời nhờ polling (mỗi 3 giây), không tải lại trang.
  await expect(page.getByTestId('chat-message').filter({ hasText: reply })).toHaveAttribute(
    'data-mine',
    'false',
    { timeout: 15_000 },
  );

  // 5. Bỏ theo dõi ở trang "Shop đang theo dõi".
  await page.goto('/account/following');
  const card = page.getByTestId('followed-store-card').filter({ hasText: 'An Fashion' });
  await expect(card).toBeVisible();
  await card.getByTestId('unfollow-store-button').click();
  await expect(page.getByText('Bạn chưa theo dõi cửa hàng nào.')).toBeVisible();
});
