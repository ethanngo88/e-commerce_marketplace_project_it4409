import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { env } from './env';

/** Hậu tố duy nhất cho mỗi lần chạy, để test chạy lại nhiều lần trên cùng database. */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}.${uniqueSuffix()}@e2e.test`;
}

/** Mật khẩu ngẫu nhiên cho tài khoản tạo trong test (có chữ và số, 8–72 ký tự). */
export function randomPassword(): string {
  return `E2e${Math.random().toString(36).slice(2, 10)}9`;
}

/** Ảnh PNG 1x1 hợp lệ để thử upload. */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Phần nội dung chính (thẻ <main>) của trang. Dùng nó thay cho `page` khi tìm phần tử
 * trên các trang mà server stream nội dung (trang chủ, danh sách sản phẩm, chi tiết
 * sản phẩm, cửa hàng) và được mở bằng `page.goto`.
 *
 * React gửi phần nội dung stream về sau trong một `<div hidden id="S:n">` ở cuối
 * `<body>`, rồi chuyển nó vào đúng chỗ. Khi React đã render chính phần đó ở client
 * trước (ví dụ ngay sau khi khôi phục phiên đăng nhập), bản HTML stream đôi khi bị bỏ
 * lại trong thẻ ẩn này. Người dùng không thấy nó, nhưng `page.getByTestId` tìm trên cả
 * trang vẫn khớp, nên locator khớp 2 phần tử và vi phạm strict mode (E2E-02 và E2E-07
 * từng hỏng ở CI vì vậy). Thẻ ẩn nằm ngoài <main>, nên tìm trong <main> chỉ khớp phần
 * người dùng đang thấy.
 */
export function mainContent(page: Page): Locator {
  return page.getByRole('main');
}

export async function loginViaUi(
  page: Page,
  email: string,
  password: string,
  redirect = '/',
): Promise<void> {
  await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
  await page.getByTestId('login-email-input').fill(email);
  await page.getByTestId('login-password-input').fill(password);
  await page.getByTestId('login-submit-button').click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function loginAdminViaUi(page: Page): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel('Email').fill(env.adminEmail);
  await page.getByLabel('Mật khẩu').fill(env.adminPassword);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** Mở chuông và bấm vào thông báo mới nhất có tiêu đề `title`. */
export async function openNotification(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: /^Thông báo/ }).click();
  await page.getByTestId('notification-link').filter({ hasText: title }).first().click();
}

/** Gọi API trực tiếp để chuẩn bị dữ liệu nhanh; trả `data` trong envelope của doc 05. */
export async function apiCall<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  options: { token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${env.apiUrl}${path}`, {
    method,
    headers: options.token
      ? { Authorization: `Bearer ${options.token}` }
      : undefined,
    data: options.data,
  });
  const text = await res.text();
  if (!res.ok()) {
    throw new Error(`${method} ${path} -> ${res.status()}: ${text}`);
  }
  return (text ? (JSON.parse(text) as { data: T }).data : undefined) as T;
}

export async function apiLogin(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<string> {
  const data = await apiCall<{ accessToken: string }>(
    request,
    'POST',
    '/auth/login',
    { data: { email, password } },
  );
  return data.accessToken;
}

interface ProductDetail {
  id: string;
  name: string;
  variants: Array<{ id: string; stock: number; isActive?: boolean }>;
}

interface CreatedOrder {
  order: {
    id: string;
    code: string;
    sellerOrders: Array<{
      id: string;
      code: string;
      items: Array<{ id: string }>;
    }>;
  };
}

/** Khách đặt một đơn COD 1 sản phẩm qua API (chuẩn bị cho kịch bản xử lý đơn). */
export async function placeCodOrder(
  request: APIRequestContext,
  token: string,
  productSlug: string,
) {
  const product = await apiCall<ProductDetail>(
    request,
    'GET',
    `/products/${productSlug}`,
  );
  const variant = product.variants.find((v) => v.stock > 0);
  if (!variant) {
    throw new Error(`Sản phẩm ${productSlug} đã hết hàng, hãy seed lại database`);
  }

  await apiCall(request, 'DELETE', '/cart', { token });
  const cart = await apiCall<{ groups: Array<{ items: Array<{ id: string }> }> }>(
    request,
    'POST',
    '/cart/items',
    { token, data: { variantId: variant.id, quantity: 1 } },
  );
  const cartItemIds = cart.groups.flatMap((g) => g.items.map((i) => i.id));

  const addresses = await apiCall<Array<{ id: string; isDefault: boolean }>>(
    request,
    'GET',
    '/users/me/addresses',
    { token },
  );
  const address = addresses.find((a) => a.isDefault) ?? addresses[0];
  if (!address) {
    throw new Error('Tài khoản khách chưa có địa chỉ, hãy seed lại database');
  }

  const created = await apiCall<CreatedOrder>(request, 'POST', '/orders', {
    token,
    data: { cartItemIds, addressId: address.id, paymentMethod: 'COD' },
  });
  const sellerOrder = created.order.sellerOrders[0];
  return {
    product,
    orderId: created.order.id,
    sellerOrderId: sellerOrder.id,
    sellerOrderCode: sellerOrder.code,
    orderItemId: sellerOrder.items[0].id,
  };
}
