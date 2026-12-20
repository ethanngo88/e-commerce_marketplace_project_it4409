# apps

Mã nguồn của hai ứng dụng nằm trong thư mục này. Mỗi ứng dụng là một project npm độc lập, có `package.json`, `node_modules` và `package-lock.json` riêng.

| Thư mục | Ứng dụng | Người khởi tạo | Task | Trạng thái |
|---------|----------|----------------|------|------------|
| `api/` | Backend NestJS | M3 | T-06 | Đã khởi tạo (NestJS, Prisma 7, Swagger, `/api/health`) |
| `web/` | Frontend Next.js | M2 | T-07 | Đã khởi tạo (Next.js 16, Tailwind 4, shadcn/ui, TanStack Query, API client) |

## Chạy nhanh Backend (`apps/api`)

```bash
# Từ thư mục gốc repo: bật PostgreSQL và Redis
docker compose up -d postgres redis

# Từ apps/api:
cd apps/api
cp .env.example .env          # điền JWT_ACCESS_SECRET và biến môi trường cần thiết
npm install
npx prisma migrate dev        # áp dụng migration (đủ 20 bảng + constraint + search index)
npx prisma generate           # sinh Prisma Client
npx prisma db seed            # dữ liệu mẫu (xem mục "Dữ liệu mẫu" bên dưới)
npm run start:dev             # API: http://localhost:4000/api · Swagger: http://localhost:4000/api/docs
```

Các lệnh kiểm tra chất lượng trong `apps/api`:

```bash
npm run lint:check            # kiểm tra ESLint
npm run typecheck             # kiểm tra kiểu TypeScript (tsc --noEmit)
npm test                      # chạy unit test (Jest)
npm run test:e2e              # chạy e2e test (Supertest)
npm run build                 # build ra dist/main.js
```

## Dữ liệu mẫu (T-09)

`npx prisma db seed` chạy [api/prisma/seed.ts](api/prisma/seed.ts) với dữ liệu trong [api/prisma/seed-data.ts](api/prisma/seed-data.ts). File `.env` cần có `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` và `SEED_USER_PASSWORD` (xem `.env.example`).

| Tài khoản | Role | Mật khẩu | Ghi chú |
|-----------|------|----------|---------|
| `admin@example.com` | ADMIN | `SEED_ADMIN_PASSWORD` | |
| `seller1@example.com` | CUSTOMER, SELLER | `SEED_USER_PASSWORD` | Store `an-fashion`: thời trang |
| `seller2@example.com` | CUSTOMER, SELLER | `SEED_USER_PASSWORD` | Store `binh-minh-tech`: điện thoại, gia dụng, sách |
| `customer@example.com` | CUSTOMER | `SEED_USER_PASSWORD` | Có một địa chỉ mặc định |

Các trường hợp có sẵn để thử:

- 19 danh mục, 2 cấp. Danh mục `dong-ho-nam` đang tắt.
- 36 sản phẩm: 34 ACTIVE, `ao-khoac-denim` là DRAFT, `cay-xanh-mini-de-ban` là HIDDEN.
- Hết hàng ở mọi variant: `giay-tay-da-bo`, `tai-nghe-gaming-rgb`. Tồn kho thấp (3): `pin-sac-du-phong-10000mah`.
- Variant `SML-BE-L` đã tắt và rẻ hơn các variant khác, nên `minPrice` của `ao-so-mi-lua-nu` vẫn là 279.000đ.
- Tìm "ao thun" phải ra 3 sản phẩm "Áo thun..." (IT-18).
- Mỗi sản phẩm có 2 ảnh thật từ Unsplash (Unsplash License, miễn phí, không cần xin phép), khai báo trong `apps/api/prisma/seed-photos.ts` kèm username tác giả. Ảnh nhúng thẳng từ `images.unsplash.com`, `publicId` có tiền tố `seed/` và không tồn tại trên Cloudinary.
- Database seed từ bản cũ còn ảnh giữ chỗ placehold.co: chạy lại `npx prisma db seed` để đổi sang ảnh thật. Chỉ sản phẩm có toàn ảnh giữ chỗ của seed mới bị đổi; ảnh người bán tự tải lên giữ nguyên.
- `ratingAvg`, `ratingCount`, `soldCount` đều bằng 0, vì chưa có đơn hàng và review.

Seed chỉ tạo bản ghi còn thiếu, không ghi đè dữ liệu đã có. Muốn đưa database về đúng dữ liệu mẫu: `npx prisma migrate reset`, rồi `npx prisma db seed`.

## Chạy nhanh Frontend (`apps/web`)

Backend phải đang chạy ở cổng 4000.

```bash
cd apps/web
cp .env.example .env.local    # PowerShell: Copy-Item .env.example .env.local
npm install
npm run dev                   # http://localhost:3000
```

Các lệnh kiểm tra: `npm run lint`, `npm run typecheck`, `npm run build`.

Những điều cần biết khi viết code frontend:

- **Gọi API:** luôn qua [web/src/lib/api.ts](web/src/lib/api.ts), không gọi `fetch` trực tiếp. Hàm trả về `data`; lỗi được ném thành `ApiError` có `status`, `code`, `message` tiếng Việt và `details` (doc 05 mục 1.5). Danh sách phân trang dùng `api.getPage()`. Kiểu response chung nằm ở [web/src/types/api.ts](web/src/types/api.ts).
- **Phiên đăng nhập:** lấy từ `useAuth()` ([web/src/contexts/auth-context.tsx](web/src/contexts/auth-context.tsx)), dùng chung cho trang mua hàng, Seller Center và Admin. API client tự gọi `/auth/refresh` khi gặp 401 rồi thử lại một lần. Không lưu token vào `localStorage`.
- **Thông báo lỗi và kết quả:** `errorMessage(err, "...")` cho câu báo lỗi, `<FeedbackBanner>` cho kết quả thao tác, `<Pager>` cho nút chuyển trang.
- **Server state:** dùng `useQuery`, `useMutation` của TanStack Query; provider ở [web/src/app/providers.tsx](web/src/app/providers.tsx).
- **Component UI:** shadcn/ui bản Radix, thêm bằng `npx shadcn@latest add <tên>`; file sinh ra nằm ở `src/components/ui/`. Hàm `cn()` lấy từ gói `cn` của shadcn (thay cho `clsx` + `tailwind-merge`).
- **Route:** khu mua sắm nằm trong `src/app/(shop)/` (dùng chung header, footer), đăng nhập và đăng ký trong `(auth)/`, Seller Center trong `seller/`, quản trị trong `admin/`.
- **Cache Components:** `next.config.ts` bật `cacheComponents` (mặc định của Next.js 16.4). Server Component đọc dữ liệu không cache (ví dụ gọi API sản phẩm) phải nằm trong `<Suspense>`, nếu không `next build` báo lỗi. Tài liệu đúng phiên bản đang dùng có sẵn trong `web/node_modules/next/dist/docs/01-app/02-guides/` (ví dụ `building.md`, `migrating-to-cache-components.md`).
- **Biến môi trường:** `NEXT_PUBLIC_API_URL` được nhúng vào code lúc build; đổi giá trị thì phải build lại.
