# E-commerce Marketplace Platform

Nền tảng thương mại điện tử nhiều người bán, lấy cảm hứng từ Amazon. Đồ án học phần IT4409 – Công nghệ Web và dịch vụ trực tuyến, nhóm 4 thành viên.

**Bản demo:** <https://ecommerce4409.xyz> (gói miễn phí của Render, lần mở đầu tiên phải chờ dịch vụ thức dậy).

**Trạng thái:** Phase 1–3 (phân tích, thiết kế, khởi tạo monorepo, Prisma 20 bảng, seed data, Docker Compose và CI) đã hoàn tất; dự án đang ở **Phase 4 – Core Development** (xem [Project Overview](docs/01_Project_Overview.md), mục 6).

## Công nghệ

| Tầng | Công nghệ |
|------|-----------|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query |
| Backend | NestJS 11, TypeScript, RESTful API (Modular Monolith) |
| Database | PostgreSQL 16, Prisma ORM 7 (`unaccent`, `pg_trgm`) |
| Khác | JWT, bcrypt, Redis 7, Cloudinary, Docker Compose, GitHub Actions, Jest, Playwright |

## Cấu trúc repository

| Đường dẫn | Nội dung |
|-----------|----------|
| [docs/](docs/) | Tài liệu phân tích, thiết kế, quy trình và [wireframe 6 màn Customer](docs/wireframes/README.md) |
| [apps/api/](apps/api/) | Backend NestJS + Prisma schema, migration và seed data |
| [apps/web/](apps/web/) | Frontend Next.js + shadcn/ui + API client dùng chung |
| [e2e/](e2e/README.md) | E2E test Playwright (T-31): 5 kịch bản chạy trên stack Docker Compose |
| [.github/](.github/) | Workflow CI (PostgreSQL, migration, seed, lint, test, build), template PR/Issue, CODEOWNERS |
| [perf/](perf/README.md) | Kiểm thử tải và Lighthouse |
| [docker-compose.prod.yml](docker-compose.prod.yml), [deploy/](deploy/) | Triển khai production: Caddy, migration, sao lưu |
| [docker-compose.yml](docker-compose.yml) | Hạ tầng đầy đủ 4 service: `postgres`, `redis`, `api`, `web` |
| [docker-compose.supabase.yml](docker-compose.supabase.yml) | Bản production trên localhost, database Supabase |
| [render.yaml](render.yaml) | Triển khai web và API lên Render, database Supabase ([hướng dẫn](docs/09_Deployment_Guide.md), mục 6.6) |

## Khởi chạy cục bộ

### Cách 1: Phát triển cục bộ (DB + Redis bằng Docker, API & Web chạy hot-reload)

```bash
# 1. Tạo file biến môi trường từ mẫu (đổi JWT_ACCESS_SECRET >= 32 ký tự)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

# 2. Khởi chạy PostgreSQL 16 và Redis 7
docker compose up -d postgres redis

# 3. Cài đặt, sinh Prisma Client, áp dụng migration và nạp dữ liệu mẫu (chạy lại nhiều lần không lỗi)
cd apps/api
npm ci
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run start:dev

# 4. Ở terminal khác, chạy Frontend
cd apps/web
npm ci
npm run dev
```

### Cách 2: Chạy toàn bộ 4 container bằng Docker Compose

```bash
docker compose up -d --build
# Lưu ý: container `api` không tự chạy migration khi khởi động.
# Lần đầu chạy (hoặc sau khi có migration mới), áp dụng migration và seed:
docker compose exec api npx prisma migrate deploy
```

### Cách 3: Chạy bản production bằng Docker với database Supabase

```bash
# apps/api/.env đã có DATABASE_URL của Supabase và khóa VNPay sandbox (docs/09 mục 5.2)
docker compose -f docker-compose.supabase.yml up -d --build --wait
```

- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:4000/api` (Health check: `GET /api/health`)
- Swagger Docs: `http://localhost:4000/api/docs` (tắt ở bản production)

Chi tiết cài đặt môi trường và triển khai xem tại [Deployment Guide](docs/09_Deployment_Guide.md).

## Kiểm thử

| Loại | Lệnh | Ghi chú |
|------|------|---------|
| Unit test | `cd apps/api && npm test` | Không cần database |
| Integration test | `cd apps/api && npm run test:e2e` | Cần database `marketplace_test` (doc 08 mục 4) |
| E2E (Playwright) | `cd e2e && npm test` | Cần stack Docker Compose đã seed, xem [e2e/README.md](e2e/README.md) |

CI chạy cả ba loại trên mỗi PR vào `develop` và `main`. Kết quả kiểm tra bảo mật: [docs/19](docs/19_T-32_Security_Review.md).

## Tài liệu

| Tài liệu | Nội dung |
|----------|----------|
| [01 – Project Overview](docs/01_Project_Overview.md) | Tổng quan, phạm vi MVP, phân công, roadmap |
| [02 – Requirements](docs/02_Requirements.md) | Software Requirement Specification |
| [03 – System Architecture](docs/03_System_Architecture.md) | Kiến trúc, cấu trúc thư mục, đặc tả module |
| [04 – Database Design](docs/04_Database_Design.md) | ERD, ràng buộc, index, trạng thái đơn hàng |
| [05 – API Documentation](docs/05_API_Documentation.md) | Đặc tả RESTful API |
| [06 – Use Cases](docs/06_Use_Cases.md) | Use Case Diagram và đặc tả |
| [07 – Git Workflow](docs/07_Git_Workflow.md) | Quy trình Git/GitHub, template, Definition of Done |
| [08 – Testing Plan](docs/08_Testing_Plan.md) | Kế hoạch kiểm thử |
| [09 – Deployment Guide](docs/09_Deployment_Guide.md) | Cài đặt và triển khai |
| [19 – T-32 Security Review](docs/19_T-32_Security_Review.md) | Kết quả checklist bảo mật doc 08 mục 6 và kiểm thử xâm nhập |
| [20 – Test Report](docs/20_Test_Report.md) | Kết quả kiểm thử chức năng, hiệu năng, giao diện, bảo mật |
| [Wireframes (T-04)](docs/wireframes/README.md) | Wireframe 6 màn hình Customer chính |
