# perf – Kiểm thử hiệu năng

Công cụ đo NFR-01 và NFR-02. Kết quả và cách đọc: [docs/20_Test_Report.md](../docs/20_Test_Report.md).

**Chỉ chạy trên máy local.** `seed.mjs` và `load.mjs` từ chối chạy nếu `DATABASE_URL` hoặc `API_URL` không trỏ tới localhost, để không ai sinh tải nhầm vào Supabase hay bản demo.

| Lệnh | Việc |
|------|------|
| `npm run seed` | Thêm 20 shop, 10.000 sản phẩm, 200 khách hàng vào database |
| `npm run load` | Chạy mọi kịch bản tải; `npm run load -- browse100 checkout` để chạy riêng |
| `npm run lighthouse` | Đo Lighthouse 5 trang chính, máy tính và di động |

## Chuẩn bị

```bash
# Database riêng, để 10.000 sản phẩm giả không lẫn vào dữ liệu đang phát triển
docker compose up -d postgres redis
docker compose exec postgres createdb -U postgres marketplace_perf
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/marketplace_perf

cd apps/api && npx prisma migrate deploy && npx prisma db seed && npm run build
# Mọi người dùng ảo đi từ một IP nên phải nâng rate limit, nếu không chỉ đo được lỗi 429
THROTTLE_LIMIT=1000000 AUTH_THROTTLE_LIMIT=100000 node dist/main.js

# Ở terminal khác
cd perf && npm ci
npm run seed
SEED_USER_PASSWORD=<giá trị trong apps/api/.env> npm run load
```

`npm run lighthouse` cần bản web đã build (`npm run build && npm start` trong `apps/web`) và Chrome; đặt `CHROME_PATH` nếu không tự tìm thấy.

Biến tùy chọn: `DURATION` (giây mỗi kịch bản, mặc định 30), `RUNS` (số lần đo Lighthouse, mặc định 5), `OUTPUT` (file kết quả, mặc định trong `results/`).
