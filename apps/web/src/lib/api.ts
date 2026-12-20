/**
 * API client dùng chung cho mọi lời gọi backend (docs/03_System_Architecture.md mục 7).
 *
 * - Trả thẳng `data` của response; lỗi được ném thành `ApiError` mang `code`, `message`
 *   tiếng Việt và `details` từ backend (doc 05 mục 1.5).
 * - Access token chỉ giữ trong bộ nhớ, không lưu vào localStorage. Refresh token nằm
 *   trong cookie httpOnly do backend đặt, nên mọi request gửi kèm cookie.
 * - Trên trình duyệt, gặp 401 thì gọi `POST /auth/refresh` một lần rồi thử lại request.
 *
 * Ví dụ:
 *   const categories = await api.get<CategoryTreeItem[]>("/categories");
 *   const page = await api.getPage<ProductSummary>("/products", { query: { q: "áo", page: 2 } });
 *   await api.post("/cart/items", { variantId, quantity: 1 });
 */
import type {
  ApiResponse,
  Paginated,
  PaginationMeta,
} from "@/types/api";

const PUBLIC_API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

/**
 * Server Components chạy trong container Docker không gọi được `localhost:4000`
 * của máy người dùng, nên dùng `API_INTERNAL_URL` (ví dụ `http://api:4000/api`) nếu có.
 * Khi web chuyển tiếp `/api` (`API_PROXY_TARGET`, docs/09 mục 6.6) thì gọi thẳng backend đó.
 */
function baseUrl(): string {
  if (typeof window === "undefined") {
    const proxyTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");
    return (
      process.env.API_INTERNAL_URL ||
      (proxyTarget ? `${proxyTarget}/api` : PUBLIC_API_URL)
    );
  }
  return PUBLIC_API_URL;
}

export class ApiError extends Error {
  constructor(
    /** HTTP status; 0 khi không kết nối được máy chủ. */
    readonly status: number,
    /** Mã lỗi của backend, ví dụ `INSUFFICIENT_STOCK` (doc 05 mục 15). */
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Thông báo tiếng Việt của backend, hoặc `fallback` nếu lỗi không đến từ backend. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

// ---------------------------------------------------------------------------
// Access token và phiên đăng nhập
// ---------------------------------------------------------------------------

let accessToken: string | null = null;
let onSessionExpired: (() => void) | null = null;
let refreshing: Promise<boolean> | null = null;

/**
 * Trình duyệt này có thể đang giữ phiên đăng nhập hay không. Cookie refresh là httpOnly
 * nên trang không đọc được; dấu này tránh việc mỗi lượt xem của khách chưa đăng nhập đều
 * gọi `/auth/refresh` rồi nhận lỗi 401. Nó không phải thông tin bí mật và không cấp quyền
 * gì. Chưa có dấu (lần đầu, hoặc trình duyệt chặn lưu trữ) thì vẫn thử refresh như thường.
 */
const SESSION_MARK_KEY = "marketplace.session";

function markSession(present: boolean): void {
  try {
    window.localStorage.setItem(SESSION_MARK_KEY, present ? "1" : "0");
  } catch {
    // Trình duyệt chặn lưu trữ: lần sau thử refresh như bình thường.
  }
}

export function mayHaveSession(): boolean {
  try {
    return window.localStorage.getItem(SESSION_MARK_KEY) !== "0";
  } catch {
    return true;
  }
}

/** Gọi khi người dùng chủ động đăng xuất. */
export function endSession(): void {
  accessToken = null;
  markSession(false);
}

/** Gọi sau khi đăng nhập, đăng ký (có token), hoặc khi token không dùng được (`null`). */
export function setAccessToken(token: string | null): void {
  accessToken = token;
  if (token) {
    markSession(true);
  }
}

export function getAccessToken(): string | null {
  return accessToken;
}

/**
 * Đăng ký hàm được gọi khi refresh thất bại, ví dụ để xóa thông tin user và chuyển
 * về trang đăng nhập. Trả về hàm hủy đăng ký.
 */
export function onSessionExpire(handler: () => void): () => void {
  onSessionExpired = handler;
  return () => {
    if (onSessionExpired === handler) {
      onSessionExpired = null;
    }
  };
}

/**
 * Lấy access token mới bằng cookie refresh. Nhiều request cùng gặp 401 chỉ tạo
 * một lời gọi refresh, vì backend xoay vòng refresh token ở mỗi lần gọi.
 */
export function refreshAccessToken(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const response = await fetch(buildUrl("/auth/refresh"), {
        method: "POST",
        credentials: "include",
      });
      const body = (await response.json().catch(() => null)) as ApiResponse<{
        accessToken: string;
      }> | null;
      if (!response.ok || !body?.success) {
        // Chỉ 401 mới chắc chắn là không có phiên; lỗi mạng hay 5xx thì lần sau thử lại.
        if (response.status === 401) {
          markSession(false);
        }
        return false;
      }
      setAccessToken(body.data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

// ---------------------------------------------------------------------------
// Gửi request
// ---------------------------------------------------------------------------

type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
  /** Header thêm vào request, ví dụ `visitorHeaders()` ở Server Components. */
  headers?: Record<string, string>;
  /** Cache của `fetch` (Server Components). */
  cache?: RequestCache;
  /** Tùy chọn riêng của Next.js, ví dụ `{ revalidate: 60 }`. */
  next?: NextFetchRequestConfig;
}

interface InternalOptions extends RequestOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Object được gửi dạng JSON; `FormData` được gửi dạng multipart (upload ảnh). */
  body?: unknown;
}

/** Các endpoint mà 401 nghĩa là sai thông tin, không phải hết hạn access token. */
const NO_REFRESH_PATHS = new Set(["/auth/login", "/auth/register", "/auth/refresh"]);

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = `${baseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      params.append(key, String(value));
    }
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

async function send(path: string, options: InternalOptions): Promise<Response> {
  const headers = new Headers({ Accept: "application/json", ...options.headers });
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  try {
    return await fetch(buildUrl(path, options.query), {
      method: options.method,
      headers,
      body,
      credentials: "include",
      signal: options.signal,
      cache: options.cache,
      next: options.next,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Không kết nối được máy chủ, vui lòng kiểm tra mạng và thử lại",
    );
  }
}

async function parse<T>(response: Response): Promise<{ data: T; meta?: PaginationMeta }> {
  if (response.status === 204) {
    return { data: undefined as T };
  }

  const body = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (body?.success === true) {
    return { data: body.data, meta: body.meta };
  }
  if (body?.success === false) {
    const { code, message, details } = body.error;
    throw new ApiError(response.status, code, message, details);
  }
  throw new ApiError(
    response.status,
    response.ok ? "INVALID_RESPONSE" : "INTERNAL_ERROR",
    "Máy chủ trả về dữ liệu không hợp lệ",
  );
}

/** Gửi request; gặp 401 trên trình duyệt thì refresh token một lần rồi gửi lại. */
async function sendWithRefresh(
  path: string,
  options: InternalOptions,
): Promise<Response> {
  let response = await send(path, options);

  const canRefresh =
    response.status === 401 &&
    typeof window !== "undefined" &&
    !NO_REFRESH_PATHS.has(path);
  if (canRefresh) {
    if (await refreshAccessToken()) {
      response = await send(path, options);
    } else {
      accessToken = null;
      onSessionExpired?.();
    }
  }

  return response;
}

async function request<T>(
  path: string,
  options: InternalOptions,
): Promise<{ data: T; meta?: PaginationMeta }> {
  return parse<T>(await sendWithRefresh(path, options));
}

/** Tên file trong header `Content-Disposition: attachment; filename="..."`. */
function filenameFrom(response: Response): string | null {
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return match?.[1] ?? null;
}

export const api = {
  get: async <T>(path: string, options: RequestOptions = {}) =>
    (await request<T>(path, { ...options, method: "GET" })).data,

  /** Danh sách có phân trang: trả cả `data` và `meta` (doc 05 mục 1.4). */
  getPage: async <T>(path: string, options: RequestOptions = {}): Promise<Paginated<T>> => {
    const { data, meta } = await request<T[]>(path, { ...options, method: "GET" });
    if (!meta) {
      throw new ApiError(200, "INVALID_RESPONSE", "Thiếu thông tin phân trang");
    }
    return { data, meta };
  },

  post: async <T>(path: string, body?: unknown, options: RequestOptions = {}) =>
    (await request<T>(path, { ...options, method: "POST", body })).data,

  put: async <T>(path: string, body?: unknown, options: RequestOptions = {}) =>
    (await request<T>(path, { ...options, method: "PUT", body })).data,

  patch: async <T>(path: string, body?: unknown, options: RequestOptions = {}) =>
    (await request<T>(path, { ...options, method: "PATCH", body })).data,

  delete: async <T = void>(path: string, options: RequestOptions = {}) =>
    (await request<T>(path, { ...options, method: "DELETE" })).data,

  /**
   * Tải một file (ví dụ báo cáo CSV) kèm access token. Lỗi vẫn ném `ApiError`
   * như các lời gọi khác.
   */
  download: async (
    path: string,
    options: RequestOptions = {},
  ): Promise<{ blob: Blob; filename: string | null }> => {
    const response = await sendWithRefresh(path, { ...options, method: "GET" });
    if (!response.ok) {
      await parse<never>(response);
    }
    return { blob: await response.blob(), filename: filenameFrom(response) };
  },
};
