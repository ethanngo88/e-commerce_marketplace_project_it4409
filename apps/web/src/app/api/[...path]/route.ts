import type { NextRequest } from "next/server";
import { visitorIpHeaders } from "@/lib/visitor-ip";

/**
 * Chuyển tiếp `/api/*` của web sang backend khi hai dịch vụ nằm ở hai domain khác nhau
 * (Render, docs/09 mục 6.6). Trình duyệt chỉ làm việc với domain của web, nên cookie
 * refresh `SameSite=Lax` vẫn được gửi và không cần CORS.
 *
 * Chỉ bật khi có `API_PROXY_TARGET` (ví dụ `https://api.example.com`), đọc lúc chạy nên
 * đổi địa chỉ backend không phải build lại. Khi chạy sau Caddy hoặc ở máy local, `/api`
 * không đi qua đây.
 *
 * Không dùng `rewrites` của Next.js: đích bị ghi cứng lúc build, request dài hơn 30 giây
 * bị cắt (backend miễn phí cần tới một phút để thức dậy), và không thêm được header IP.
 */

/** Header chỉ có nghĩa giữa hai đầu của một kết nối, hoặc do `fetch` tự đặt lại. */
const DROPPED_REQUEST_HEADERS = [
  "accept-encoding",
  "connection",
  "content-length",
  "expect",
  "host",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  // IP của khách được gửi lại bằng `visitorIpHeaders`; bản do khách gửi thì bỏ.
  "x-forwarded-for",
  "x-proxy-secret",
  "x-visitor-ip",
];
/** `fetch` đã giải nén nội dung nên hai header đầu không còn đúng. */
const DROPPED_RESPONSE_HEADERS = [
  "content-encoding",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
];

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ success: false, error: { code, message } }, { status });
}

function unavailable() {
  return errorResponse(
    503,
    "SERVICE_UNAVAILABLE",
    "Máy chủ đang khởi động, vui lòng thử lại sau ít phút",
  );
}

async function forward(
  request: NextRequest,
  { params }: RouteContext<"/api/[...path]">,
): Promise<Response> {
  const { path } = await params;
  const target = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");
  if (!target) {
    return errorResponse(404, "NOT_FOUND", "Không tìm thấy tài nguyên");
  }

  const url = `${target}/api/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
  const headers = new Headers(request.headers);
  DROPPED_REQUEST_HEADERS.forEach((name) => headers.delete(name));
  for (const [name, value] of Object.entries(
    visitorIpHeaders(request.headers),
  )) {
    headers.set(name, value);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: request.method,
      headers,
      // Chuyển thẳng luồng dữ liệu, không giữ cả ảnh tải lên trong bộ nhớ.
      ...(hasBody ? { body: request.body, duplex: "half" } : {}),
      redirect: "manual",
      cache: "no-store",
      signal: request.signal,
    } as RequestInit);
  } catch (error) {
    if (request.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    console.error(
      `API proxy: ${request.method} /api/${path.join("/")} failed`,
      error,
    );
    return unavailable();
  }

  // Trang lỗi HTML của nền tảng khi backend đang thức dậy hoặc đang được cập nhật.
  const isJson = upstream.headers.get("content-type")?.includes("json");
  if ([502, 503, 504].includes(upstream.status) && !isJson) {
    await upstream.body?.cancel();
    return unavailable();
  }

  // `new Headers` giữ đủ từng dòng Set-Cookie.
  const responseHeaders = new Headers(upstream.headers);
  DROPPED_RESPONSE_HEADERS.forEach((name) => responseHeaders.delete(name));
  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export {
  forward as DELETE,
  forward as GET,
  forward as HEAD,
  forward as PATCH,
  forward as POST,
  forward as PUT,
};
