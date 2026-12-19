/**
 * Đo Lighthouse cho các trang chính ở cả máy tính và di động (NFR-02, mẫu báo cáo mục 8.4).
 *
 *   WEB_URL=http://localhost:3000 CHROME_PATH=/đường/dẫn/chrome npm run lighthouse
 *
 * Mỗi trang đo RUNS lần (mặc định 5) và lấy trung vị từng chỉ số, vì kết quả dao động.
 * Điểm số lấy ở chế độ mặc định của Lighthouse (4G chậm được suy ra bằng mô hình, giống
 * PageSpeed Insights). Với di động, LCP còn được đo lần nữa khi trình duyệt bị giới hạn
 * băng thông, độ trễ và CPU thật sự (`throttlingMethod: devtools`), cột `lcpThrottledMs`.
 * Chỉ đo trang không cần đăng nhập: Lighthouse mở trình duyệt mới nên không có phiên.
 */
import { mkdir, writeFile } from "node:fs/promises";
import * as chromeLauncher from "chrome-launcher";
import lighthouse, { desktopConfig } from "lighthouse";

const WEB = (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
const EXTRA_FLAGS = process.env.CHROME_FLAGS?.split(" ").filter(Boolean) ?? [];
const RUNS = Number(process.env.RUNS ?? 5);
const PAGES = {
  "Trang chủ": "/",
  "Danh sách sản phẩm": "/products",
  "Chi tiết sản phẩm": process.env.PRODUCT_PATH ?? "/products/ao-so-mi-lua-nu",
  "Trang cửa hàng": process.env.STORE_PATH ?? "/stores/an-fashion",
  "Đăng nhập": "/login",
};
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

async function measure(path, config, flags = {}) {
  const runs = [];
  while (runs.length < RUNS) {
    const chrome = await chromeLauncher.launch({
      chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", ...EXTRA_FLAGS],
    });
    try {
      const { lhr } = await lighthouse(
        WEB + path,
        { port: chrome.port, onlyCategories: CATEGORIES, logLevel: "error", ...flags },
        config,
      );
      // Trace hỏng (hiếm, khi máy đang bận): bỏ lần đó và đo lại thay vì ghi số 0.
      if (lhr.audits["cumulative-layout-shift"].numericValue !== undefined) runs.push(lhr);
    } finally {
      chrome.kill();
    }
  }
  return runs;
}

const rows = [];
const problems = {};
for (const [name, path] of Object.entries(PAGES)) {
  for (const mode of ["Máy tính", "Di động"]) {
    const runs = await measure(path, mode === "Máy tính" ? desktopConfig : undefined);
    const metric = (id) => median(runs.map((lhr) => lhr.audits[id].numericValue));
    const score = (id) => Math.round(median(runs.map((lhr) => lhr.categories[id].score)) * 100);
    const row = {
      page: name,
      mode,
      performance: score("performance"),
      accessibility: score("accessibility"),
      bestPractices: score("best-practices"),
      seo: score("seo"),
      lcpMs: Math.round(metric("largest-contentful-paint")),
      tbtMs: Math.round(metric("total-blocking-time")),
      cls: +metric("cumulative-layout-shift").toFixed(3),
      transferKb: Math.round(metric("total-byte-weight") / 1024),
    };
    if (mode === "Di động") {
      const throttled = await measure(path, undefined, { throttlingMethod: "devtools" });
      row.lcpThrottledMs = Math.round(
        median(throttled.map((lhr) => lhr.audits["largest-contentful-paint"].numericValue)),
      );
    }
    rows.push(row);
    console.log(JSON.stringify(row));
    for (const audit of Object.values(runs[0].audits)) {
      if (audit.score !== null && audit.score < 0.9 && audit.scoreDisplayMode === "binary") {
        (problems[`${audit.id}: ${audit.title}`] ??= []).push(`${name} (${mode})`);
      }
    }
  }
}

console.table(rows);
for (const [audit, pages] of Object.entries(problems)) console.log(`- ${audit}\n    ${pages.join(", ")}`);
await mkdir("results", { recursive: true });
await writeFile(
  process.env.OUTPUT ?? "results/lighthouse.json",
  JSON.stringify({ at: new Date().toISOString(), url: WEB, runs: RUNS, rows, problems }, null, 2),
);
