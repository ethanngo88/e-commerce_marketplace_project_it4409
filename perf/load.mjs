/**
 * Kiểm thử tải API (NFR-01). Chạy: `npm run load` hoặc `npm run load -- browse100 checkout`.
 *
 * Hai kiểu tải:
 * - "có nghỉ": mỗi người dùng ảo gửi request, chờ phản hồi, nghỉ ngẫu nhiên 0,5–1,5 giây
 *   rồi gửi tiếp. Gần với người dùng thật, dùng để đối chiếu ngưỡng p95 < 500 ms.
 * - "không nghỉ" (autocannon): mỗi kết nối gửi request tiếp theo ngay khi có phản hồi.
 *   Dùng để tìm điểm bão hòa, nặng hơn nhiều so với cùng số người dùng thật.
 */
import { mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import autocannon from "autocannon";
import { requireEnv, requireLocal } from "./guard.mjs";

const API = requireLocal("API_URL", process.env.API_URL ?? "http://localhost:4000/api");
const DURATION = Number(process.env.DURATION ?? 30);
const ORIGIN = new URL(API).origin;
const BASE_PATH = new URL(API).pathname;
const TOTAL_PRODUCTS = 10_000;
const KEYWORDS = ["ao thun", "Điện thoại", "tai nghe", "giày", "dong ho", "noi com", "balo", "sach", "loa mini", "den ban"];
const SORTS = ["newest", "price_asc", "price_desc", "best_selling", "rating"];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const int = (max) => 1 + Math.floor(Math.random() * max);
const get = (path) => ({ method: "GET", path: BASE_PATH + path });

const categories = await fetch(`${API}/categories`)
  .then((res) => res.json())
  .then((body) => body.data.flatMap((c) => [c, ...(c.children ?? [])]).map((c) => c.slug));

const READS = {
  home: () => get("/products?sort=newest&limit=8&page=1"),
  categories: () => get("/categories"),
  list: () => get(`/products?sort=${pick(SORTS)}&limit=12&page=${int(50)}`),
  filter: () => get(`/products?categorySlug=${pick(categories)}&minPrice=100000&maxPrice=${int(19) * 100000 + 100000}&sort=price_asc&limit=12&page=1`),
  search: () => get(`/products?q=${encodeURIComponent(pick(KEYWORDS))}&limit=12&page=${int(3)}`),
  detail: () => get(`/products/perf-san-pham-${int(TOTAL_PRODUCTS)}`),
};

/** Tỉ lệ thao tác khi lướt web: 35% danh sách/lọc, 20% tìm kiếm, 35% chi tiết, 10% trang chủ. */
const BROWSE_MIX = [
  ["home", 10], ["categories", 5], ["list", 15], ["filter", 15], ["search", 20], ["detail", 35],
];

function browse() {
  let ticket = Math.random() * 100;
  for (const [name, weight] of BROWSE_MIX) {
    if ((ticket -= weight) < 0) return READS[name]();
  }
  return READS.detail();
}

function percentile(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : 0;
}

function summarize({ name, users, mode, seconds, times, statuses, failures }) {
  times.sort((a, b) => a - b);
  const rejected = Object.entries(statuses).reduce((sum, [status, n]) => sum + (status >= 400 ? n : 0), 0);
  const total = times.length + failures;
  return {
    scenario: name,
    users,
    mode,
    seconds: +seconds.toFixed(1),
    requests: total,
    rps: +(times.length / seconds).toFixed(1),
    p50: +percentile(times, 50).toFixed(1),
    p95: +percentile(times, 95).toFixed(1),
    p99: +percentile(times, 99).toFixed(1),
    max: +percentile(times, 100).toFixed(1),
    errorPct: +(((rejected + failures) / Math.max(total, 1)) * 100).toFixed(2),
    statuses,
    failures,
  };
}

/** Không nghỉ: autocannon giữ số kết nối cố định. Tự tính phân vị vì autocannon không có p95. */
function saturate({ name, users, makeRequests }) {
  const times = [];
  const statuses = {};
  return new Promise((resolve, reject) => {
    const instance = autocannon(
      {
        url: ORIGIN,
        connections: users,
        duration: DURATION,
        timeout: 15,
        setupClient: (client) => client.setRequests(makeRequests()),
      },
      (error, result) =>
        error
          ? reject(error)
          : resolve(summarize({ name, users, mode: "không nghỉ", seconds: result.duration, times, statuses, failures: result.errors })),
    );
    instance.on("response", (_client, status, _bytes, ms) => {
      times.push(ms);
      statuses[status] = (statuses[status] ?? 0) + 1;
    });
  });
}

const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function send({ method, path, headers, body }) {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    const req = http.request(ORIGIN + path, { method, headers, agent, timeout: 15_000 }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        resolve({ status: res.statusCode, ms: performance.now() - startedAt, body: Buffer.concat(chunks).toString() }),
      );
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(body);
  });
}

/** Có nghỉ: `users` người dùng ảo vào dần trong 1 giây đầu, mỗi người lặp gửi – chờ – nghỉ. */
async function paced({ name, users, makeRequests }) {
  const times = [];
  const statuses = {};
  let failures = 0;
  const startedAt = performance.now();
  const endsAt = startedAt + DURATION * 1000;
  await Promise.all(
    Array.from({ length: users }, async () => {
      const requests = makeRequests();
      await sleep(Math.random() * 1000);
      for (let i = 0; performance.now() < endsAt; i = (i + 1) % requests.length) {
        const request = requests[i].setupRequest ? requests[i].setupRequest(requests[i]) : requests[i];
        try {
          const { status, ms, body } = await send(request);
          times.push(ms);
          statuses[status] = (statuses[status] ?? 0) + 1;
          requests[i].onResponse?.(status, body);
        } catch {
          failures += 1;
        }
        await sleep(500 + Math.random() * 1000);
      }
    }),
  );
  const seconds = (performance.now() - startedAt) / 1000;
  return summarize({ name, users, mode: "có nghỉ 0,5–1,5 giây", seconds, times, statuses, failures });
}

const reads = (make) => () => Array.from({ length: 200 }, make);

let sessions;
/** Đăng nhập trước 200 tài khoản perf-user-*, tuần tự, không tính vào kết quả đo. */
async function getSessions() {
  if (sessions) return sessions;
  const password = requireEnv("SEED_USER_PASSWORD");
  const call = async (path, token, body) => {
    const res = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return (await res.json()).data;
  };
  sessions = [];
  for (let n = 1; n <= 200; n++) {
    const email = `perf-user-${String(n).padStart(3, "0")}@example.com`;
    const { accessToken } = await call("/auth/login", null, { email, password });
    const [address] = await call("/users/me/addresses", accessToken);
    const { data } = await fetch(`${API}/products/perf-san-pham-${n}`).then((r) => r.json());
    sessions.push({ token: accessToken, addressId: address.id, variantId: data.variants[0].id });
  }
  return sessions;
}

/** Mỗi kết nối là một khách: thêm vào giỏ rồi đặt đơn COD, lặp lại. */
async function checkout({ users, runner }) {
  const pool = await getSessions();
  let next = 0;
  const makeRequests = () => {
    const user = pool[next++ % pool.length];
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${user.token}` };
    let cartItemIds = [];
    return [
      {
        method: "POST",
        path: `${BASE_PATH}/cart/items`,
        headers,
        body: JSON.stringify({ variantId: user.variantId, quantity: 1 }),
        onResponse: (status, body) => {
          if (status === 201) cartItemIds = JSON.parse(body).data.groups.flatMap((g) => g.items).map((i) => i.id);
        },
      },
      {
        method: "POST",
        path: `${BASE_PATH}/orders`,
        headers,
        setupRequest: (req) => ({
          ...req,
          body: JSON.stringify({ cartItemIds, addressId: user.addressId, paymentMethod: "COD" }),
        }),
      },
    ];
  };
  return runner({ name: "Thêm giỏ hàng + đặt đơn COD", users, makeRequests });
}

async function login({ users }) {
  const password = requireEnv("SEED_USER_PASSWORD");
  const makeRequests = () =>
    Array.from({ length: 50 }, () => ({
      method: "POST",
      path: `${BASE_PATH}/auth/login`,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: `perf-user-${String(int(200)).padStart(3, "0")}@example.com`, password }),
    }));
  return paced({ name: "Đăng nhập", users, makeRequests });
}

const single = (name, make) => () => paced({ name, users: 100, makeRequests: reads(make) });
const mixed = (users, runner) => () => runner({ name: "Lướt web hỗn hợp", users, makeRequests: reads(browse) });

const SCENARIOS = {
  list: single("Danh sách sản phẩm", READS.list),
  filter: single("Lọc theo danh mục, giá", READS.filter),
  search: single("Tìm kiếm không dấu", READS.search),
  detail: single("Chi tiết sản phẩm", READS.detail),
  browse50: mixed(50, paced),
  browse100: mixed(100, paced),
  browse200: mixed(200, paced),
  browse300: mixed(300, paced),
  browse400: mixed(400, paced),
  checkout: () => checkout({ users: 50, runner: paced }),
  login: () => login({ users: 20 }),
  max10: mixed(10, saturate),
  max25: mixed(25, saturate),
  max50: mixed(50, saturate),
  max100: mixed(100, saturate),
  max200: mixed(200, saturate),
  checkoutMax: () => checkout({ users: 50, runner: saturate }),
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENARIOS);
const results = [];
for (const name of names) {
  if (!SCENARIOS[name]) throw new Error(`Không có kịch bản "${name}". Có: ${Object.keys(SCENARIOS).join(", ")}`);
  const result = await SCENARIOS[name]();
  results.push({ id: name, ...result });
  const { statuses, ...row } = result;
  console.log(`${name.padEnd(12)} ${JSON.stringify(row)} ${JSON.stringify(statuses)}`);
}
agent.destroy();
const output = process.env.OUTPUT ?? "results/load.json";
await mkdir("results", { recursive: true });
await writeFile(output, JSON.stringify({ at: new Date().toISOString(), node: process.version, results }, null, 2));
