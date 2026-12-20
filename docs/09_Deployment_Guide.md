# 09 – Deployment Guide

> **Trạng thái (20/12/2026):** mục 1–5 đã chạy thật. Bản Compose production (mục 6.3) đã build và khởi động trên GitHub Actions, chưa triển khai lên máy chủ công khai.
>
> Có ba file Compose, chọn theo việc cần làm:
>
> | File | Database | Dùng khi |
> |------|----------|----------|
> | `docker-compose.yml` | PostgreSQL trong Docker | Phát triển, chạy E2E |
> | `docker-compose.supabase.yml` | Supabase | Chạy thử bản production trên localhost trước khi triển khai (mục 5.2) |
> | `docker-compose.prod.yml` | PostgreSQL trong Docker | Triển khai trên VPS (mục 6) |

## 1. Yêu cầu phần mềm

| Phần mềm | Phiên bản | Ghi chú |
|----------|-----------|---------|
| Node.js | 24.x hoặc 26.x, tối thiểu 24.9 | NestJS 12 kết hợp với Jest không chạy được trên bản thấp hơn. Cả nhóm thống nhất một bản major và ghi vào `.nvmrc` khi khởi tạo |
| npm | Đi kèm Node.js | `apps/api` và `apps/web` là hai project npm độc lập (doc 03 mục 5) |
| Docker Desktop | Bản mới nhất | Trên Windows cần bật WSL 2 |
| Git | ≥ 2.40 | |
| VS Code | – | Extension đề xuất: Oxc, ESLint, Prettier, Prisma, Tailwind CSS IntelliSense |

Ai cần cài gì:

- **Node.js:** mọi thành viên viết và chạy code.
- **Docker:** dùng để chạy PostgreSQL và Redis khi lập trình, và để chạy toàn bộ hệ thống. Máy không chạy được Docker có thể dùng một database PostgreSQL trên cloud (ví dụ Neon) và đặt `DATABASE_URL` tương ứng.

Cài trên Windows bằng winget (chạy trong PowerShell), sau đó mở lại terminal:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Docker.DockerDesktop
```

Sau khi cài, khởi động Docker Desktop một lần và chờ đến khi nó báo đang chạy. Trên macOS và Linux, cài Node.js LTS và Docker từ trang chủ hoặc trình quản lý gói. Kiểm tra:

```bash
node -v
npm -v
docker --version
docker compose version
```

**Vị trí thư mục dự án.** Đường dẫn chỉ nên gồm chữ không dấu, số, `-` và `_`. Trên Windows, ký tự `&` trong đường dẫn (ví dụ `...\Web&Server\...`) làm hỏng các lệnh `npm run` và bước cài những thư viện có script, vì `cmd.exe` coi `&` là dấu nối hai lệnh.

## 2. Các thành phần triển khai

```mermaid
flowchart LR
    U["Người dùng"] -->|HTTPS| RP["Reverse proxy<br/>(Caddy)"]
    RP -->|"/"| WEB["web<br/>Next.js :3000"]
    RP -->|"/api"| API["api<br/>NestJS :4000"]
    API --> PG[("postgres :5432")]
    API --> RD[("redis :6379")]
    API --> CL["Cloudinary"]
    API <--> VN["VNPay Sandbox"]
```

| Service | Image | Cổng | Volume |
|---------|-------|------|--------|
| `postgres` | `postgres:16-alpine` | 5432 | `pgdata` |
| `redis` | `redis:7-alpine` | 6379 | – |
| `api` | Build từ `apps/api/Dockerfile` | 4000 | – |
| `web` | Build từ `apps/web/Dockerfile` | 3000 | – |
| `caddy` (chỉ production) | `caddy:2-alpine` | 80, 443 | `caddy_data` |

## 3. Biến môi trường

Mỗi ứng dụng có file mẫu riêng liệt kê đủ tên biến với giá trị giả. Mỗi người sao chép file mẫu rồi điền giá trị. **Không commit file `.env` thật.**

| Ứng dụng | File mẫu | Sao chép thành |
|----------|----------|----------------|
| Backend | `apps/api/.env.example` | `apps/api/.env` |
| Frontend | `apps/web/.env.example` | `apps/web/.env.local` |

| Biến | Dùng bởi | Mô tả | Ví dụ (giá trị giả) |
|------|----------|-------|---------------------|
| `NODE_ENV` | api | Môi trường | `development` |
| `DATABASE_URL` | api | Chuỗi kết nối PostgreSQL | `postgresql://postgres:postgres@localhost:5432/marketplace_dev` |
| `DATABASE_POOL_MAX` | api | Số kết nối PostgreSQL tối đa của một tiến trình API. Dùng Supabase thì đặt `5` (mục 5.1) | `10` |
| `REDIS_URL` | api | Chuỗi kết nối Redis | `redis://localhost:6379` |
| `API_PORT` | api | Cổng backend | `4000` |
| `CORS_ORIGIN` | api | Địa chỉ của web được phép gọi API; nhiều địa chỉ thì cách nhau bằng dấu phẩy | `http://localhost:3000` |
| `TRUST_PROXY_HOPS` | api | Số reverse proxy đứng trước backend, dùng để lấy IP thật của client cho rate limit. Để `0` khi không có proxy, nếu không client có thể giả IP | `0` |
| `PROXY_SHARED_SECRET` | api, web | Tùy chọn. Khóa chung để API tin IP của khách do web chuyển tới, khi web và API là hai dịch vụ công khai riêng (mục 6.6) | chuỗi ngẫu nhiên ≥ 32 ký tự |
| `THROTTLE_LIMIT` | api | Số request tối đa mỗi phút trên một IP. Chỉ nâng khi chạy Playwright E2E (`e2e/README.md`) | `100` |
| `AUTH_THROTTLE_LIMIT` | api | Số lần đăng nhập/đăng ký tối đa mỗi phút trên một IP (chống dò mật khẩu). Chỉ nâng khi chạy E2E | `10` |
| `JWT_ACCESS_SECRET` | api | Khóa ký access token; bắt buộc ở mọi môi trường | chuỗi ngẫu nhiên ≥ 32 ký tự |
| `JWT_ACCESS_EXPIRES_IN` | api | Thời hạn access token | `15m` |
| `REFRESH_TOKEN_EXPIRES_DAYS` | api | Thời hạn refresh token | `7` |
| `BCRYPT_ROUNDS` | api | Cost của bcrypt | `10` |
| `CLOUDINARY_CLOUD_NAME` | api | Tài khoản Cloudinary | – |
| `CLOUDINARY_API_KEY` | api | | – |
| `CLOUDINARY_API_SECRET` | api | | – |
| `VNPAY_TMN_CODE` | api | Mã website do VNPay sandbox cấp | – |
| `VNPAY_HASH_SECRET` | api | Khóa ký của VNPay | – |
| `VNPAY_PAYMENT_URL` | api | URL cổng thanh toán | `https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html` |
| `VNPAY_RETURN_URL` | api | Trang kết quả ở frontend | `http://localhost:3000/checkout/result` |
| `VNPAY_API_URL` | api | API đối soát (querydr) và hoàn tiền (refund), phải cùng môi trường với `VNPAY_PAYMENT_URL`. Chỉ dùng khi đã có `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET` | `https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction` |
| `PAYMENT_EXPIRES_MINUTES` | api | Hạn thanh toán online | `15` |
| `SHIPPING_FEE_PER_SELLER_ORDER` | api | Phí vận chuyển cố định (VND) | `30000` |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | api (seed) | Tài khoản Admin ban đầu. Mật khẩu 8–72 ký tự, có chữ và số; không nhận giá trị mẫu khi database nằm ngoài máy này | `admin@example.com` |
| `SEED_USER_PASSWORD` | api (seed) | Mật khẩu chung của `seller1`, `seller2`, `customer@example.com`; chỉ dùng ở development và test, production không cần | – |
| `NEXT_PUBLIC_API_URL` | web | URL backend mà trình duyệt gọi | `http://localhost:4000/api` |
| `API_INTERNAL_URL` | web | Tùy chọn. URL backend cho Server Components khi web chạy trong Docker; để trống thì dùng `NEXT_PUBLIC_API_URL` | `http://api:4000/api` |
| `API_PROXY_TARGET` | web | Tùy chọn. Địa chỉ backend (không có `/api`) để web chuyển tiếp `/api/*`; đặt kèm `NEXT_PUBLIC_API_URL=/api` (mục 6.6) | `https://api.example.com` |
| `VISITOR_IP_HEADER` | web | Tùy chọn. Header chứa IP của khách do nền tảng ghi. Để trống thì lấy phần tử cuối của `X-Forwarded-For` | `cf-connecting-ip` |
| `NEXT_PUBLIC_SITE_URL` | web | URL công khai của frontend, dùng cho canonical, Open Graph, `robots.txt`, `sitemap.xml` | `http://localhost:3000` |

Tạo chuỗi ngẫu nhiên cho JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Backend kiểm tra biến môi trường khi khởi động (validation trong `ConfigModule`) và dừng ngay nếu thiếu biến bắt buộc. Biến có tiền tố `NEXT_PUBLIC_` được nhúng vào mã phía trình duyệt, nên không đặt secret vào đó.

## 4. Chạy ở môi trường development

Quy ước viết code của hai ứng dụng ở [apps/README.md](../apps/README.md). Phần dưới đây là quy trình sau khi khởi tạo xong.

Cách làm việc hằng ngày: chạy PostgreSQL và Redis bằng Docker, chạy `api` và `web` trực tiếp bằng Node.js để có hot reload.

```bash
# 1. Lấy code
git clone <repo-url>
cd <thư-mục-repo>
git checkout develop

# 2. Khởi động PostgreSQL và Redis
docker compose up -d postgres redis

# 3. Backend (terminal 1)
cd apps/api
cp .env.example .env          # rồi điền giá trị
npm install
npx prisma generate           # sinh Prisma Client vào src/generated (thư mục này không có trong git)
npx prisma migrate dev        # tạo bảng theo các migration có sẵn
npx prisma db seed            # tạo dữ liệu mẫu
npm run start:dev             # http://localhost:4000/api

# 4. Frontend (terminal 2)
cd apps/web
cp .env.example .env.local
npm install
npm run dev                   # http://localhost:3000
```

Kiểm tra:

| Địa chỉ | Kỳ vọng |
|---------|---------|
| `http://localhost:4000/api/health` | `{ "success": true, "data": { "status": "ok", "db": "up" } }` |
| `http://localhost:4000/api/docs` | Trang Swagger |
| `http://localhost:3000` | Trang chủ có sản phẩm mẫu |

Chạy toàn bộ bằng Docker (dùng để kiểm tra tích hợp và E2E):

```bash
docker compose up --build
```

Container `api` cần file `apps/api/.env` với `JWT_ACCESS_SECRET` hợp lệ (tạo từ `.env.example` như bước 3 ở trên); thiếu biến này thì container dừng ngay khi khởi động.

### 4.1 Thử thanh toán và hoàn tiền VNPay ở local

1. Đăng ký tài khoản sandbox tại <https://sandbox.vnpayment.vn/devreg>, rồi điền `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET` trong email vào `apps/api/.env`. Không commit hai giá trị này.
2. `VNPAY_PAYMENT_URL` phải đúng như `vnp_Url` trong email, và `VNPAY_API_URL` cùng tên miền với nó. Khóa cũ dùng `sandbox.vnpayment.vn`, khóa mới dùng `sandbox.vnpaytest.vn`.
3. Khởi động lại API, đặt một đơn chọn VNPay, chọn ngân hàng NCB và nhập thẻ test trong email.
4. Để thử hoàn tiền: hủy đơn (hoặc một kiện), đăng nhập Admin, vào **Thanh toán**, bấm **Hoàn tiền** → **Hoàn qua VNPay**.

IPN là lời gọi từ máy chủ VNPay tới backend nên `localhost` không nhận được. Không cần IPN vẫn thử được: lúc khách quay về, backend tự hỏi VNPay bằng querydr, và nếu không hỏi được thì ghi nhận theo URL return đã ký.

**Lỗi đã biết của sandbox (kiểm tra ngày 19/12/2026):** API `merchant_webapi/api/transaction` trả mã `99 Unexpected error`, không có chữ ký, cho mọi yêu cầu querydr và refund. Vì vậy **Hoàn qua VNPay** sẽ báo chưa rõ kết quả; đợi 30 giây, bấm **Kết luận** → **Chưa hoàn**, rồi **Đã hoàn thủ công**. Cần hỏi `kythuatctt@vnpay.vn` trước khi dựa vào hai API này. Đừng dùng chung cổng 4000 với container `marketplace_api`: chạy `docker stop marketplace_api marketplace_web` trước khi chạy API và web bằng `npm`. Muốn thử chính IPN thì dùng tunnel (ngrok, Cloudflare Tunnel) và khai báo URL công khai làm IPN URL trong trang quản trị VNPay sandbox.

Integration test không đọc `.env`, nên khóa thật trong máy không ảnh hưởng tới test.

## 5. Làm việc với database

Các lệnh chạy trong thư mục `apps/api`.

| Việc cần làm | Lệnh |
|--------------|------|
| Tạo migration sau khi sửa `schema.prisma` | `npx prisma migrate dev --name <ten_mo_ta>` |
| Áp dụng migration mới sau khi pull code | `npx prisma migrate dev` |
| Sinh lại Prisma Client | `npx prisma generate` |
| Xem dữ liệu bằng giao diện | `npx prisma studio` |
| Nạp dữ liệu mẫu (chạy lại nhiều lần không lỗi, không ghi đè dữ liệu đã có) | `npx prisma db seed` |
| Xóa và tạo lại database development | `npx prisma migrate reset`, rồi `npx prisma db seed` |
| Áp dụng migration ở production | `npx prisma migrate deploy` |

- Dùng **Prisma 7** và giữ `prisma`, `@prisma/client` ở cùng một phiên bản. Không chạy `npm install prisma@latest`: thẻ `latest` trên npm hiện trỏ tới bản thử nghiệm Prisma 8, có bộ lệnh khác.
- Luôn gọi Prisma qua `npx` để dùng đúng bản đã cài trong project.
- Từ Prisma 7, `migrate dev` không tự chạy `generate`. Sau khi đổi schema phải chạy `npx prisma generate`.
- Không dùng `prisma db push` trên nhánh chung vì lệnh này không tạo file migration.
- Không chạy `migrate dev` hay `migrate reset` trên database production.
- Không sửa file migration đã merge; muốn thay đổi thì tạo migration mới.

### 5.1 Dùng database trên Supabase

Backend vẫn truy cập qua Prisma; chỉ cần đổi `DATABASE_URL`. Project URL, publishable key và secret key của Supabase dành cho Data API nên ứng dụng không dùng tới, và không key nào trong số đó tạo được bảng.

1. Trên Supabase Dashboard, bấm **Connect** và sao chép chuỗi **Session pooler** (cổng `5432`). Không dùng Transaction pooler (cổng `6543`) vì Prisma Migrate không chạy qua đó được.
2. Trong `apps/api/.env`, đặt `DATABASE_URL` bằng chuỗi đó, thay mật khẩu database và thêm `?uselibpqcompat=true&sslmode=require` vào cuối để kết nối được mã hóa. Ký tự đặc biệt trong mật khẩu phải được mã hóa URL (ví dụ `@` thành `%40`).
3. Đặt `SEED_ADMIN_PASSWORD` và `SEED_USER_PASSWORD` thành mật khẩu riêng. Seed từ chối giá trị trong `.env.example` vì file đó công khai.
4. Đặt `DATABASE_POOL_MAX=5`: Session pooler mặc định chỉ nhận 15 kết nối cho mọi nơi đang dùng database. Vượt quá thì API báo `EMAXCONNSESSION`.
5. Chạy:

```bash
cd apps/api
npx prisma migrate deploy
npx prisma db seed
npm run start:dev
```

6. Mở `http://localhost:4000/api/health`, kết quả phải có `"db": "up"`.

Lưu ý:

- Khi `.env` trỏ tới Supabase, **không chạy** `prisma migrate reset` hay `prisma migrate dev`: `reset` xóa toàn bộ dữ liệu trên Supabase.
- Container `api` trong `docker-compose.yml` luôn dùng PostgreSQL của Docker, không đọc `DATABASE_URL` trong `.env`. Muốn chạy Docker với Supabase thì dùng file ở mục 5.2.
- Nên chọn khu vực gần Việt Nam (ví dụ Singapore). Đặt một đơn gửi khoảng 25 câu lệnh lần lượt, nên mỗi 100ms độ trễ làm bước đặt hàng chậm thêm khoảng 2,5 giây.
- Mọi bảng đã bật RLS (doc 04 mục 6.4). Bảng mới phải tự bật RLS trong migration.

### 5.2 Chạy bản production bằng Docker với database Supabase

`docker-compose.supabase.yml` dựng ba container `redis`, `api`, `web` từ đúng các Dockerfile dùng để triển khai. Trình duyệt chỉ làm việc với cổng 3000, web chuyển tiếp `/api/*` sang API giống như trên Render (mục 6.6). API lấy `DATABASE_URL`, khóa JWT, VNPay và Cloudinary trong `apps/api/.env`.

Chuẩn bị: `apps/api/.env` đã điền như mục 5.1, kèm `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET` (bản production không khởi động nếu thiếu hai khóa này). Dừng các tiến trình đang chiếm cổng 3000 và 4000, kể cả container của `docker-compose.yml` (`docker compose down`).

```bash
# Ở thư mục gốc repo
docker compose -f docker-compose.supabase.yml up -d --build --wait

curl http://localhost:3000/api/health      # phải có "db":"up"
```

Mở `http://localhost:3000`. Các lệnh khác:

| Việc | Lệnh (thêm `-f docker-compose.supabase.yml` sau `docker compose`) |
|------|------|
| Xem log | `logs -f api web` |
| Áp dụng migration mới lên Supabase | `run --rm migrate` |
| Đổi mật khẩu các tài khoản mẫu | `run --rm --build passwords` (mục 5.3) |
| Dừng | `down` |

- Mọi thao tác ghi thẳng vào Supabase: đơn đặt thử, tài khoản tạo thử đều là dữ liệu thật ở đó.
- Migration không tự chạy, để việc bật container không âm thầm đổi schema của database dùng chung.
- `NODE_ENV=production` nên Swagger tắt. Cookie refresh có thuộc tính `Secure`; Chrome, Edge và Firefox vẫn nhận cookie này trên `http://localhost`, Safari thì không.
- Cổng chỉ mở cho chính máy đó (`127.0.0.1`), máy khác trong mạng không truy cập được.

### 5.3 Đổi mật khẩu các tài khoản mẫu

Seed giữ nguyên tài khoản đã có, nên sửa `SEED_*` trong `.env` rồi chạy lại seed không đổi được mật khẩu. Trước khi đưa hệ thống lên Internet, bốn tài khoản `admin`, `seller1`, `seller2`, `customer` phải có mật khẩu khác giá trị mẫu:

1. Trong `apps/api/.env`, đặt `SEED_ADMIN_PASSWORD` và `SEED_USER_PASSWORD` thành mật khẩu mới: 8–72 ký tự, có chữ và số. Chỉ dùng chữ, số và các dấu `-`, `_`, `.`, `!`, vì `$`, `#` và dấu nháy có ý nghĩa riêng trong file `.env`.
2. Chạy một trong hai lệnh:

```bash
# Chỉ cần Docker, ở thư mục gốc repo
docker compose -f docker-compose.supabase.yml run --rm --build passwords

# Hoặc khi đã cài Node.js
cd apps/api && npm run seed:passwords
```

Lệnh in ra từng tài khoản đã đổi (không in mật khẩu) và đăng xuất mọi phiên cũ của chúng. Mật khẩu mẫu bị từ chối.

## 6. Triển khai production

### 6.1 Lựa chọn hạ tầng

| Phương án | Ưu điểm | Nhược điểm |
|-----------|---------|------------|
| **A. Một VPS chạy Docker Compose** | Giống hệt môi trường local; học được quy trình triển khai thực tế; có IP công khai cho IPN | Cần thuê VPS (khoảng 2 vCPU, 2–4GB RAM); tự quản lý |
| **B. Render và Supabase, gói miễn phí** (nhóm chọn ngày 20/12/2026) | Không tốn phí, không quản lý server; HTTPS có sẵn; tự triển khai khi `main` có commit mới và CI đạt | Dịch vụ ngủ sau 15 phút không có người dùng, lần mở tiếp theo chờ khoảng một phút; CPU chỉ 0,1 nhân nên chậm hơn VPS |
| **C. Frontend trên Vercel, backend trên Render hoặc Railway** | Frontend không ngủ | Quản lý ở hai nơi. Backend không đặt trên Vercel được vì cần tiến trình chạy liên tục để hủy đơn quá hạn thanh toán |

Nhóm dùng phương án B cho bản demo, các bước ở mục 6.6. Mục 6.2 đến 6.5 dành cho phương án A, dùng khi có VPS. Ở phương án B và C, web và API khác domain nên cookie refresh (`SameSite=Lax`) không được gửi; web phải chuyển tiếp `/api/*` để trình duyệt chỉ thấy một domain.

### 6.2 Cấu hình khác biệt so với development

| Hạng mục | Development | Production |
|----------|-------------|------------|
| `NODE_ENV` | `development` | `production` |
| Secret | Giá trị tạm | Chuỗi ngẫu nhiên mạnh, khác hoàn toàn development |
| Mật khẩu PostgreSQL | `postgres` | Mật khẩu mạnh; không mở cổng 5432 ra Internet |
| Cookie refresh token | `secure=false` | `secure=true` |
| `CORS_ORIGIN` | `http://localhost:3000` | Domain thật |
| `TRUST_PROXY_HOPS` | `0` | `1`: request của trình duyệt qua Caddy, request của Server Components do web gửi kèm IP của khách (`visitorHeaders()`), cả hai đều có đúng một tầng. Để `0` thì mọi trang render trên server bị tính chung một IP và chạm rate limit |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000/api` | `https://<domain>/api`; phải đặt trước khi build frontend |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | `https://<domain>`; phải đặt trước khi build frontend vì `robots.txt` được sinh lúc build |
| Swagger | Bật | Tắt hoặc đặt sau xác thực |
| Log | Dễ đọc | JSON |
| HTTPS | Không | Bắt buộc, Caddy tự cấp chứng chỉ |
| Dữ liệu seed | Đầy đủ dữ liệu mẫu | Chỉ roles, tài khoản Admin, danh mục |

### 6.3 Các bước triển khai lần đầu

Các file dùng cho production:

| File | Nội dung |
|------|----------|
| `docker-compose.prod.yml` | 6 service: `caddy`, `postgres`, `redis`, `migrate`, `api`, `web`, và `seed` chạy tay |
| `deploy/Caddyfile` | HTTPS tự động; `/api/*` đi tới API, còn lại đi tới web, cùng một domain |
| `deploy/.env.example` | Mẫu biến môi trường production |
| `deploy/backup-db.sh`, `deploy/restore-db.sh` | Sao lưu và khôi phục (mục 7.2) |

```mermaid
flowchart LR
    U["Trình duyệt"] -- "HTTPS 443" --> C["Caddy"]
    V["VNPay (IPN)"] -- "HTTPS 443" --> C
    subgraph VPS["VPS – mạng nội bộ Docker"]
        C -- "/api/*" --> A["api :4000"]
        C -- "còn lại" --> W["web :3000"]
        W -- "SSR, kèm IP của khách" --> A
        A --> P[("postgres :5432")]
        A --> R[("redis :6379")]
        M["migrate (chạy rồi thoát)"] --> P
    end
    A --> CL["Cloudinary"]
    A --> VQ["VNPay API"]
```

Chỉ Caddy mở cổng 80 và 443. PostgreSQL, Redis, API và web không truy cập được từ Internet.

```bash
# Trên VPS (Ubuntu), đã cài Docker và trỏ domain về IP của VPS

# 1. Lấy code từ nhánh main
git clone <repo-url> marketplace && cd marketplace
git checkout main

# 2. Tạo file .env production (không nằm trong repo) và điền đủ giá trị
cp deploy/.env.example .env
nano .env && chmod 600 .env

# 3. Build và khởi động. Service `migrate` áp dụng migration trước khi API chạy;
#    thiếu biến bắt buộc thì Compose báo tên biến và dừng.
docker compose -f docker-compose.prod.yml up -d --build --wait

# 4. Tạo role, tài khoản Admin và danh mục (chỉ lần đầu)
docker compose -f docker-compose.prod.yml run --rm seed

# 5. Kiểm tra
curl https://<domain>/api/health
```

Sau đó khai báo IPN URL `https://<domain>/api/payments/vnpay/ipn` trong trang quản trị VNPay sandbox.

### 6.4 Cập nhật phiên bản

```bash
deploy/backup-db.sh                                   # sao lưu trước khi chạy migration mới
git pull origin main
docker compose -f docker-compose.prod.yml up -d --build --wait
```

Migration tự chạy. Nếu migration lỗi, `migrate` thoát với mã khác 0 và API bản mới không khởi động.

### 6.5 Quay lại phiên bản trước

```bash
git checkout <tag-phiên-bản-trước>
docker compose -f docker-compose.prod.yml up -d --build --wait
```

Prisma không tự đảo ngược migration. Nếu phiên bản mới đã thay đổi schema theo cách không tương thích với code cũ, cần khôi phục database từ bản sao lưu (mục 7.2).

### 6.6 Triển khai lên Render

Bản demo chạy tại <https://ecommerce4409.xyz> từ ngày 20/12/2026. Các bước dưới đây dùng để dựng lại từ đầu hoặc chuyển sang tài khoản Render khác.

```mermaid
flowchart LR
    U["Trình duyệt"] -- "HTTPS" --> W["web (Render)"]
    W -- "/api/* và SSR,<br/>kèm IP của khách + khóa chung" --> A["api (Render)"]
    V["VNPay (IPN)"] -- "HTTPS" --> A
    A --> P[("PostgreSQL<br/>(Supabase)")]
    A --> R[("Key Value<br/>(Render)")]
```

`render.yaml` ở thư mục gốc khai báo đủ ba dịch vụ: `it4409-marketplace-web`, `it4409-marketplace-api` và `it4409-marketplace-cache`, đều ở Singapore, dùng gói miễn phí và nằm trong một project riêng tên `it4409-marketplace`. Tên miền của web là `ecommerce4409.xyz`.

**Trước khi bắt đầu**

1. Đổi mật khẩu bốn tài khoản mẫu (mục 5.3).
2. Áp dụng migration lên Supabase nếu có migration mới (mục 5.2). Gói miễn phí của Render không có bước tự chạy migration trước khi triển khai.
3. Merge vào `main`, CI đạt.
4. Dừng bản Docker trên máy (`docker compose -f docker-compose.supabase.yml down`), để không chiếm kết nối của Supabase.

**Tạo dịch vụ**

1. Đăng nhập [dashboard.render.com](https://dashboard.render.com).
2. **New > Blueprint**. Repo nằm trong danh sách thì bấm **Connect**. Không có (repo của người khác) thì điền `https://github.com/ethanngo88/e-commerce_marketplace_project_it4409` vào ô **Public Git Repository**. Chọn nhánh `main`; Render đọc `render.yaml` và liệt kê ba dịch vụ sẽ tạo.
3. Điền các biến mà Render hỏi, lấy giá trị từ `apps/api/.env`:

| Biến | Bắt buộc | Ghi chú |
|------|----------|---------|
| `DATABASE_URL` | Có | Chuỗi Session pooler, có `?uselibpqcompat=true&sslmode=require` ở cuối |
| `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` | Có | Thiếu thì API không khởi động ở production |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Không | Thiếu thì không tải ảnh lên được |

`JWT_ACCESS_SECRET` và `PROXY_SHARED_SECRET` do Render sinh ngẫu nhiên, không phải điền.

4. Bấm **Deploy Blueprint** và chờ hai dịch vụ build xong (lần đầu khoảng 2 phút).
5. Mở từng dịch vụ và xem địa chỉ ở đầu trang. Nếu API khác `https://it4409-marketplace-api.onrender.com` (tên đã có người dùng) thì sửa `API_PROXY_TARGET` trong `render.yaml`; web khác `https://it4409-marketplace-web.onrender.com` thì sửa `CORS_ORIGIN`.

**Trỏ tên miền** (quản lý ở Mắt Bão)

| Loại | Tên | Giá trị |
|------|-----|---------|
| `A` | `@` | `216.24.57.1` |
| `CNAME` | `www` | `it4409-marketplace-web.onrender.com` |

Xóa các bản ghi `A`, `AAAA`, `CNAME` cũ của `@` và `www`, kể cả bản ghi trang chờ của nhà đăng ký. Sau đó mở dịch vụ web trên Render, mục **Settings > Custom Domains**, bấm **Verify**. Render tự cấp chứng chỉ HTTPS trong vài phút và chuyển `www` về tên miền chính. Trong lúc chờ DNS, địa chỉ `https://it4409-marketplace-web.onrender.com` vẫn dùng được.

**Kiểm tra**

```bash
curl https://it4409-marketplace-api.onrender.com/api/health   # "db":"up"
curl https://ecommerce4409.xyz/api/health                     # cùng kết quả, đi qua web
curl https://ecommerce4409.xyz/robots.txt                     # dòng Sitemap đúng domain
```

Sau đó đăng nhập, tải lại trang (phải vẫn đăng nhập), đặt một đơn COD, tải một ảnh lên. Khai báo IPN URL trong trang quản trị VNPay sandbox: `https://it4409-marketplace-api.onrender.com/api/payments/vnpay/ipn`.

**Cần biết khi dùng gói miễn phí**

- Dịch vụ tạo từ ô **Public Git Repository** không tự cập nhật khi `main` có code mới: mở từng dịch vụ và bấm **Manual Deploy > Deploy latest commit**. Muốn tự cập nhật thì chủ repo cài ứng dụng [Render trên GitHub](https://github.com/apps/render) cho repo này.
- Dịch vụ ngủ sau 15 phút không có request. Web vừa thức thì gọi API ngay (`instrumentation.ts`) để hai bên khởi động song song. Trước buổi demo nên mở trang trước vài phút.
- Khi API ngủ, đơn VNPay quá hạn chưa được hủy; API thức dậy thì xử lý trong vòng một phút.
- Cả tài khoản Render có 750 giờ chạy miễn phí mỗi tháng, dùng chung cho các dịch vụ. Đừng đặt dịch vụ uptime gọi liên tục để giữ cả hai dịch vụ thức: 2 × 24 × 30 = 1.440 giờ. Buổi demo cần chạy ổn định thì nâng gói trong vài ngày.
- Key Value chỉ là bộ nhớ đệm và mất dữ liệu khi khởi động lại. Hệ quả: người dùng vừa bị khóa có thể dùng nốt access token cũ, tối đa 15 phút.
- Có migration mới: sao lưu, chạy `docker compose -f docker-compose.supabase.yml run --rm --build migrate` trên máy **trước** khi merge vào `main`.
- Quay lại phiên bản trước: trong trang dịch vụ trên Render, mở **Events**, chọn bản cũ và bấm **Rollback**.

## 7. Vận hành

### 7.1 Giám sát

| Hạng mục | Cách làm |
|----------|----------|
| Health check | `GET /api/health`; khai báo `healthcheck` trong Docker Compose để container tự khởi động lại |
| Kiểm tra từ bên ngoài | Dịch vụ uptime miễn phí (ví dụ UptimeRobot) gọi health check mỗi 5 phút |
| Log | `docker compose -f docker-compose.prod.yml logs -f api`. Mỗi request một dòng JSON: `requestId`, phương thức, đường dẫn, mã trạng thái, thời gian xử lý, `userId`. Không ghi query string, body, token hay email |
| Truy vết một lỗi | Response nào cũng có header `X-Request-Id`. Lấy mã đó rồi `docker compose -f docker-compose.prod.yml logs api \| grep <mã>` để thấy dòng request và stack trace |
| Lỗi | Mọi lỗi 500 được log kèm stack trace và `requestId` ở server, không trả về client |
| Tài nguyên | `docker stats` |

### 7.2 Sao lưu và khôi phục

```bash
deploy/backup-db.sh                                        # tạo backups/marketplace_<ngày>_<giờ>.dump
deploy/restore-db.sh backups/marketplace_20261220_020000.dump   # ghi đè toàn bộ dữ liệu, có hỏi lại
```

`backup-db.sh` chỉ giữ 7 bản gần nhất và đặt quyền file chỉ chủ sở hữu đọc được, vì bản sao lưu chứa thông tin cá nhân của khách. `restore-db.sh` đọc thử file trước khi đụng tới database và khôi phục trong một transaction, nên file hỏng hoặc lỗi giữa chừng không làm mất dữ liệu đang có. Kết quả thử khôi phục: doc 20 mục 5.

Đặt cron chạy `backup-db.sh` hằng ngày (mẫu dòng cron ở đầu file) và chép bản sao lưu sang máy khác. Ảnh sản phẩm nằm ở Cloudinary nên không cần sao lưu riêng.

## 8. Checklist trước khi phát hành

- [ ] PR `develop` → `main` đã được merge; CI pass, bao gồm E2E.
- [ ] Đã gắn tag phiên bản.
- [ ] `.env` production đủ biến; secret khác với development.
- [ ] Cổng PostgreSQL và Redis không mở ra Internet.
- [ ] HTTPS hoạt động; HTTP tự chuyển hướng sang HTTPS.
- [ ] `prisma migrate deploy` chạy thành công.
- [ ] Bốn tài khoản mẫu đã đổi mật khẩu (mục 5.3); Admin đăng nhập được.
- [ ] Upload ảnh lên Cloudinary hoạt động.
- [ ] Thanh toán VNPay sandbox thành công; IPN cập nhật được trạng thái đơn.
- [ ] Kịch bản nghiệm thu MVP (doc 02 mục 5) chạy trọn vẹn trên production.
- [ ] Đã có bản sao lưu database và đã thử khôi phục.
- [ ] Tài liệu trong `docs/` khớp với phiên bản đang chạy.

## 9. Sự cố thường gặp

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|------------|------------------------|------------|
| `P1001: Can't reach database server` | Container PostgreSQL chưa chạy hoặc `DATABASE_URL` sai | `docker compose ps`; trong Docker dùng host `postgres`, ngoài Docker dùng `localhost` |
| API hoặc container `api` dừng ngay, log báo `Invalid environment configuration: JWT_ACCESS_SECRET` | Chưa có `apps/api/.env`, hoặc secret ngắn hơn 32 ký tự | `cp apps/api/.env.example apps/api/.env` rồi điền secret (mục 3) |
| Lỗi kiểu dữ liệu Prisma sau khi pull | Chưa sinh lại client hoặc chưa chạy migration | `npx prisma migrate dev`, rồi `npx prisma generate` |
| Lệnh `prisma` báo không có `migrate` hay `generate` | Đã cài nhầm Prisma 8 qua `npm install prisma@latest` | Trả `prisma` và `@prisma/client` trong `package.json` về bản 7, chạy lại `npm install` |
| Jest báo `ERR_REQUIRE_ASYNC_MODULE` | Node.js thấp hơn 24.9 | Nâng Node.js lên 24.x mới nhất hoặc 26.x |
| Cổng 5432, 3000 hoặc 4000 đã bị dùng | Có chương trình khác chiếm cổng | Dừng chương trình đó hoặc đổi cổng trong file `.env` của ứng dụng |
| API báo `EMAXCONNSESSION: max clients reached in session mode` | Quá 15 kết nối tới Session pooler của Supabase | Đặt `DATABASE_POOL_MAX=5`, dừng bản API không dùng (ví dụ Docker trên máy) |
| Trên Render, đăng nhập trả 403 `CROSS_SITE_REQUEST_REJECTED` | Địa chỉ đang mở không có trong `CORS_ORIGIN` của API | Thêm địa chỉ đó vào `CORS_ORIGIN` trong `render.yaml` (mục 6.6) |
| Trình duyệt báo lỗi CORS | `CORS_ORIGIN` không khớp URL frontend | Sửa `apps/api/.env`, khởi động lại backend |
| Đăng nhập xong, tải lại trang bị đăng xuất | Cookie refresh không được gửi | Kiểm tra `credentials: 'include'` ở frontend, `credentials: true` ở CORS, và thuộc tính `secure`/`sameSite` của cookie |
| VNPay báo sai chữ ký | Sai `VNPAY_HASH_SECRET` hoặc sắp xếp tham số không đúng | Đối chiếu secret; sắp xếp tham số theo bảng chữ cái trước khi ký |
| IPN không được gọi | URL IPN không truy cập được từ Internet | Khi đã cấu hình khóa VNPay, backend tự hỏi VNPay bằng querydr lúc khách quay về và trước khi hủy đơn quá hạn, nên đơn vẫn được ghi nhận. Muốn test chính IPN thì dùng tunnel ở local và kiểm tra cấu hình trên trang VNPay sandbox |
| Hot reload không hoạt động trên Windows | Mã nguồn nằm trên ổ Windows nhưng chạy trong container Linux | Chạy `api` và `web` trực tiếp bằng Node.js (mục 4), chỉ dùng Docker cho database |
| `npm run` trên Windows báo `'...\node_modules\.bin\' is not recognized as an internal or external command` | Đường dẫn thư mục dự án chứa ký tự `&` | Đổi tên thư mục hoặc chuyển dự án sang đường dẫn không có ký tự đặc biệt (mục 1) |
