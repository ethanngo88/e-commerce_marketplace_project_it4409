# 20 – Báo cáo kiểm thử

- **Phiên bản được kiểm thử:** `a03cb91` (nhánh `feature/quality-testing`, gồm phần hoàn tiền VNPay của PR #26).
- **Thời gian:** 19–20/12/2026.
- **Kế hoạch:** [08_Testing_Plan.md](08_Testing_Plan.md). **Bảo mật:** chi tiết ở [19_T-32_Security_Review.md](19_T-32_Security_Review.md) mục 6.

| Nhóm | Kết quả |
|------|---------|
| Chức năng | 689 ca tự động đạt, 0 ca không đạt, 1 ca chưa chạy (thiếu khóa Cloudinary) |
| Hiệu năng | 200 người dùng đồng thời, 10.000 sản phẩm: p95 = 62,2 ms, không lỗi. Bão hòa ở khoảng 300 request/giây |
| Giao diện | Accessibility 100/100 ở 5 trang đo bằng Lighthouse; LCP của trang chủ và danh sách dưới 2,5 giây khi giới hạn mạng 4G thật |
| Bảo mật | Không còn lỗ hổng mức cao. 3 lỗi tìm thấy đã sửa |

## 1. Kiểm thử chức năng

| Loại | Công cụ | Số ca | Đạt | Không đạt | Chưa chạy |
|------|---------|-------|-----|-----------|-----------|
| Unit test | Jest | 499 (45 file) | 499 | 0 | 0 |
| Integration test | Jest, Supertest, PostgreSQL 16 | 173 (16 file) | 173 | 0 | 0 |
| E2E | Playwright, Chromium | 18 (10 file) | 17 | 0 | 1 |
| **Tổng** | | **690** | **689** | **0** | **1** |

Ca chưa chạy là tải ảnh lên Cloudinary thật trong E2E-03. Phần xử lý ảnh đã được integration test kiểm tra với Cloudinary giả.

**Độ phủ** (Istanbul, gộp unit và integration, không tính mã do Prisma sinh): 92,4% dòng, 74,6% nhánh. Riêng tầng service 93,2% dòng, vượt ngưỡng 70% của NFR-11. Nếu chỉ tính unit test, tầng service đạt 76,4%; ba module `chat`, `vouchers`, `refunds` gần như chỉ được integration test phủ.

**Kiểm thử có bắt được lỗi không.** Cố ý đưa 11 lỗi vào một bản sao mã nguồn rồi chạy lại test: cả 11 đều bị phát hiện, 10 bởi test và 1 bởi TypeScript lúc biên dịch.

| Lỗi đưa vào | Bị phát hiện bởi |
|-------------|------------------|
| Trừ kho không kiểm tra còn đủ hàng | `commerce`, `commerce-challenger` (3 ca) |
| Chấp nhận mọi chữ ký VNPay | `commerce` IT-10 |
| Quên `@Roles(ADMIN)` ở trang quản lý banner | `authorization-matrix` |
| Sửa, xóa địa chỉ không kiểm tra chủ sở hữu | `security` #3 |
| Bỏ bước chặn ký tự NUL và JSON lồng sâu | `security` #7 |
| Tính thiếu phí vận chuyển | `commerce` IT-06 |
| Bỏ giới hạn số lượt dùng mã giảm giá | `vouchers` |
| Cho hoàn tiền lần hai khi lần đầu chưa rõ kết quả | `vnpay-refund` (4 ca) |
| Đảo điều kiện khóa tài khoản | `core-flows` (2 ca) |
| Ghi cả query string vào log | `request-logger.spec` |
| Trả `passwordHash` trong thông tin người dùng | TypeScript |

**Kịch bản trên hệ thống đang chạy.** Ngoài các ca tự động, 17 kịch bản được chạy trên hệ thống thật (không giả lập service): 16 đạt, 1 bị chặn (hoàn tiền qua API của sandbox VNPay). Đáng chú ý: 100 khách cùng mua mặt hàng còn 10 chiếc thì đúng 10 đơn thành công; 40 khách tranh mã giảm giá còn 5 lượt thì đúng 5 đơn được giảm; một khách gửi 6 đơn cùng lúc với mã dùng một lần thì chỉ một đơn thành công.

**Thanh toán trên sandbox VNPay thật** (chạy tay ngày 19/12 ở commit `20e8934`, thẻ thử NCB; mã nguồn phần thanh toán không đổi từ đó): thanh toán thành công và đơn chuyển sang Đang xử lý; sửa URL trả về bị từ chối vì sai chữ ký; tải lại trang kết quả không ghi nhận hai lần; Customer không gọi được API hoàn tiền; hoàn tiền thủ công cập nhật đúng trạng thái và gửi thông báo. Hoàn tiền qua API **chưa xác nhận được**: API `merchant_webapi` của sandbox trả lỗi 99 cho mọi yêu cầu, kể cả truy vấn giao dịch.

### 1.1 Thử theo vai trò ngày 20/12/2026

Trình duyệt Chromium đi hết các trang và thao tác của từng vai trò trên bản production (`NODE_ENV=production`), dữ liệu seed mới. Cloudinary và cổng VNPay là bản giả lập ở máy local.

| Vai trò | Nội dung | Số bước |
|---------|----------|---------|
| Khách chưa đăng nhập | Trang chủ, banner, tìm, lọc, sắp xếp, phân trang, chi tiết, cửa hàng, trang cần đăng nhập, 404 | 27 |
| Người mua | Đăng ký, hồ sơ, ảnh đại diện, mật khẩu, địa chỉ, giỏ hàng, mã giảm giá, COD, VNPay (thành công, thất bại, trả lại, hủy), hủy kiện, nhận hàng, đánh giá, theo dõi, chat, thông báo | 46 |
| Người bán | Đăng ký bán, bị từ chối rồi gửi lại, sản phẩm, ảnh, biến thể, tồn kho, đơn hàng, mã giảm giá, cửa hàng, thống kê | 32 |
| Admin | 13 trang quản trị, khóa tài khoản, duyệt và tạm ngưng người bán, danh mục, cấm sản phẩm, hủy đơn, hoàn tiền, ẩn đánh giá, banner, thông báo, CSV, nhật ký | 30 |

Đợt này tìm thấy 7 lỗi (BUG-010 đến BUG-016, mục 4). Sau khi sửa, cả 135 bước chạy lại đều đạt. Test tự động tăng lên 501 unit (46 file) và 175 integration.

Cùng ngày, sau khi sửa tiếp BUG-017 đến BUG-023 và thêm cấu hình Render (doc 09 mục 6.6), toàn bộ được chạy lại với web chuyển tiếp `/api` giống trên Render: 523 unit, 178 integration, 18/18 E2E và 135 bước theo vai trò đều đạt.

Sau đó mã nguồn được dọn lại mà không đổi tính năng: gộp 5 đoạn đổi trạng thái kiện hàng của khách, người bán và Admin về một chỗ, chia nhỏ các file dài, bỏ khai báo, event và thư viện không dùng. Kết quả chạy lại: 563 unit (58 file), 178 integration, 18/18 E2E, 135/135 bước theo vai trò; không có lỗi nào trong log của API và web.

## 2. Kiểm thử hiệu năng và chịu tải

**Môi trường.** Một máy ảo 2 vCPU (Xeon 2,3 GHz), 8 GB RAM chạy tất cả: PostgreSQL 16, Redis 7, một tiến trình API (bản production, Node.js 26) và máy sinh tải. Vì máy sinh tải giành CPU với hệ thống, kết quả thấp hơn khi chạy tách máy. Chưa đo trên Internet nên không có độ trễ mạng.

**Dữ liệu.** 10.036 sản phẩm, 20.102 biến thể, 22 shop, 224 tài khoản. Mỗi kịch bản chạy 60 giây. Giới hạn 100 request/phút/IP được nâng lên vì mọi người dùng ảo đi từ một IP.

### 2.1 Tải gần với thực tế

Mỗi người dùng ảo gửi request, chờ phản hồi, nghỉ ngẫu nhiên 0,5–1,5 giây rồi gửi tiếp. "Lướt web hỗn hợp" gồm 35% chi tiết sản phẩm, 20% tìm kiếm, 15% danh sách, 15% lọc, 10% trang chủ, 5% danh mục.

| Kịch bản | Tải | Trung vị | Phân vị 95 | Request/giây | Tỉ lệ lỗi |
|----------|-----|----------|------------|--------------|-----------|
| Danh sách sản phẩm | 100 người dùng | 16,5 ms | 78,4 ms | 95,1 | 0% |
| Lọc theo danh mục, giá | 100 người dùng | 7,1 ms | 15,8 ms | 97,0 | 0% |
| Tìm kiếm không dấu | 100 người dùng | 13,7 ms | 54,2 ms | 96,0 | 0% |
| Chi tiết sản phẩm | 100 người dùng | 3,8 ms | 6,9 ms | 97,3 | 0% |
| Lướt web hỗn hợp | 50 người dùng | 7,7 ms | 18,1 ms | 48,5 | 0% |
| Lướt web hỗn hợp | 100 người dùng | 7,4 ms | 21,0 ms | 96,7 | 0% |
| Lướt web hỗn hợp | 200 người dùng | 10,6 ms | 62,2 ms | 191,0 | 0% |
| Lướt web hỗn hợp | 300 người dùng | 91,9 ms | 473 ms | 254,8 | 0% |
| Lướt web hỗn hợp | 400 người dùng | 294 ms | 868 ms | 290,6 | 0% |
| Thêm giỏ hàng + đặt đơn COD | 50 người dùng | 12,9 ms | 27,9 ms | 47,8 | 0% |
| Đăng nhập | 20 người dùng | 69,0 ms | 137 ms | 18,2 | 0% |

**NFR-01 đạt:** API đọc có p95 dưới 500 ms với 10.000 sản phẩm ở 100 và 200 người dùng đồng thời, trong khi quy mô nhóm đặt ra là dưới 100. Ở 300 người dùng p95 vẫn còn dưới ngưỡng (473 ms); ở 400 người dùng p95 lên 868 ms: vượt ngưỡng nhưng chưa phát sinh lỗi.

### 2.2 Tìm điểm bão hòa

Mỗi kết nối gửi request tiếp theo ngay khi có phản hồi (autocannon), nặng hơn nhiều so với cùng số người dùng thật.

| Kịch bản | Tải | Trung vị | Phân vị 95 | Request/giây | Tỉ lệ lỗi |
|----------|-----|----------|------------|--------------|-----------|
| Lướt web hỗn hợp | 10 kết nối | 33,3 ms | 57,2 ms | 289,6 | 0% |
| Lướt web hỗn hợp | 25 kết nối | 80,1 ms | 126 ms | 309,8 | 0% |
| Lướt web hỗn hợp | 50 kết nối | 167 ms | 263 ms | 297,6 | 0% |
| Lướt web hỗn hợp | 100 kết nối | 330 ms | 482 ms | 311,1 | 0% |
| Lướt web hỗn hợp | 200 kết nối | 703 ms | 1.074 ms | 285,1 | 0% |
| Thêm giỏ hàng + đặt đơn COD | 50 kết nối | 297 ms | 576 ms | 179,7 | 0% |

Thông lượng đứng ở khoảng 300 request/giây dù tăng từ 10 lên 200 kết nối, còn thời gian phản hồi tăng tương ứng: hệ thống chậm dần, không sập. Đặt hàng đạt khoảng 180 request/giây, tức 90 đơn/giây.

**Tính đúng sau tải.** Sau 6.850 đơn tạo ra trong lúc đo: số lượng đã bán khớp với tồn kho còn lại ở cả 50 biến thể, không đơn nào sai tổng tiền, không đơn nào rỗng.

### 2.3 Điểm nghẽn

Khi lướt web, PostgreSQL dùng khoảng 1,1 nhân CPU, API khoảng 0,55 nhân. Câu lệnh tốn nhất là `COUNT(*)` để tính tổng số trang: 8,1 ms vì phải đọc cả 10.000 sản phẩm, trong khi câu lấy 12 sản phẩm chỉ mất 0,2 ms nhờ index. Nhóm chưa sửa vì đã đạt ngưỡng. Nếu cần chịu tải cao hơn: cache tổng số trong Redis vài chục giây, hoặc chỉ đếm khi sang trang đầu.

Với đăng nhập, bcrypt chiếm gần hết CPU của API (khoảng 18 lượt/giây dùng hết một nhân). Đây là chủ ý của thuật toán băm, và đã có giới hạn 10 lần/phút/IP.

## 3. Giao diện, di động, khả năng truy cập

### 3.1 Lighthouse

Lighthouse 13.9.1, Chromium, bản build production trên máy local, trung vị của 5 lần đo ngày 20/12/2026. Ảnh sản phẩm lấy từ một CDN giả lập trên máy local vì môi trường đo không ra Internet, nên **phải đo lại trên bản demo online** trước khi đưa vào báo cáo như số liệu chính thức.

"LCP ước tính" là cách tính mặc định của Lighthouse. "LCP đo thật" là khi trình duyệt bị giới hạn băng thông 1,6 Mbps, độ trễ 150 ms và CPU chậm 4 lần.

| Trang | Chế độ | Performance | Accessibility | Best Practices | SEO | LCP ước tính | LCP đo thật | TBT | CLS |
|-------|--------|-------------|---------------|----------------|-----|--------------|-------------|-----|-----|
| Trang chủ | Máy tính | 100 | 100 | 96 | 100 | 0,26 s | – | 1 ms | 0,024 |
| Trang chủ | Di động | 99 | 100 | 96 | 100 | 0,92 s | 2,00 s | 149 ms | 0,000 |
| Danh sách sản phẩm | Máy tính | 100 | 100 | 96 | 100 | 0,67 s | – | 3 ms | 0,024 |
| Danh sách sản phẩm | Di động | 92 | 100 | 96 | 100 | 2,96 s | 2,42 s | 194 ms | 0,000 |
| Chi tiết sản phẩm | Máy tính | 100 | 100 | 96 | 92 | 0,60 s | – | 5 ms | 0,024 |
| Chi tiết sản phẩm | Di động | 94 | 100 | 96 | 92 | 1,96 s | 2,22 s | 252 ms | 0,000 |
| Trang cửa hàng | Máy tính | 100 | 100 | 96 | 92 | 0,68 s | – | 9 ms | 0,024 |
| Trang cửa hàng | Di động | 94 | 100 | 96 | 92 | 2,98 s | 2,35 s | 121 ms | 0,008 |
| Đăng nhập | Máy tính | 100 | 100 | 96 | 63 | 0,63 s | – | 1 ms | 0,000 |
| Đăng nhập | Di động | 93 | 100 | 96 | 63 | 3,02 s | 3,32 s | 136 ms | 0,000 |

Các điểm bị trừ còn lại: request làm mới phiên của khách chưa đăng nhập trả 401 nên hiện lỗi ở console; trang đăng nhập cố ý không cho máy tìm kiếm lập chỉ mục; thẻ mô tả của trang động được gửi theo luồng nên Lighthouse không thấy (Bing, Facebook vẫn nhận được trong `<head>`). Trang đăng nhập có LCP trên 2,5 giây vì form chỉ hiện sau khi tải xong JavaScript.

### 3.2 So với trước khi sửa (di động)

Cùng máy, cùng dữ liệu, cùng cách đo; "trước" là commit `20e8934`.

| Trang | Performance | Accessibility | LCP đo thật | CLS | Dung lượng tải |
|-------|-------------|---------------|-------------|-----|----------------|
| Trang chủ | 98 → 99 | 96 → 100 | 2,02 s → 2,00 s | 0,000 → 0,000 | 704 → 468 KB |
| Danh sách sản phẩm | 87 → 92 | 96 → 100 | 6,32 s → 2,42 s | 0,008 → 0,000 | 796 → 486 KB |
| Chi tiết sản phẩm | 92 → 94 | 94 → 100 | 2,20 s → 2,22 s | 0,041 → 0,000 | 537 → 391 KB |
| Trang cửa hàng | 74 → 94 | 96 → 100 | 6,54 s → 2,35 s | 0,218 → 0,008 | 799 → 486 KB |
| Đăng nhập | 89 → 93 | 100 → 100 | 3,24 s → 3,32 s | 0,000 → 0,000 | 423 → 339 KB |

Đã làm: render trang đầu của danh sách sản phẩm trên server; ảnh lấy đúng cỡ hiển thị từ CDN; bớt 85 KB font trùng; giữ chỗ để footer không bị đẩy xuống.

### 3.3 Khả năng truy cập

axe quét 37 trang ở hai khổ màn hình theo WCAG 2.2 mức A và AA. Trước khi sửa có 6 loại vấn đề: nút và liên kết ảnh không có tên, ô nhập không có nhãn, tương phản màu thấp, vùng chạm nhỏ, tên nút không khớp chữ hiển thị. Sau khi sửa: không còn vấn đề nào. 22 trang trong số đó được kiểm tra lại ở mỗi lần chạy CI (E2E-10).

### 3.4 Trình duyệt và thiết bị

| Trình duyệt | Cách thử | Kết quả |
|-------------|----------|---------|
| Chromium 1280×900 | Playwright, 10 kịch bản | Đạt |
| Chromium giả lập Pixel 5, 360×740 và 390×844 | Playwright E2E-09, E2E-10 | Đạt |
| Edge 159 | GitHub Actions, `browsers.yml` (PR #27) | Đạt 17/17, 1 ca bỏ qua |
| Firefox 159 | Như trên, trừ E2E-09 vì Firefox không giả lập được điện thoại | Đạt 15/15, 1 ca bỏ qua |
| Safari trên iPhone, Chrome trên Android thật | Thủ công | Chưa thử |

## 4. Lỗi phát hiện

| Mã | Lỗi | Mức | Phát hiện bởi | Trạng thái |
|----|-----|-----|---------------|------------|
| BUG-001 | Ký tự NUL trên URL hoặc trong JSON làm API trả 500 | Trung bình | Kịch bản tấn công | Đã sửa, `fix(api)` |
| BUG-002 | JSON lồng 20.000 cấp làm tràn stack, trả 500 | Trung bình | Kịch bản tấn công | Đã sửa, `fix(api)` |
| BUG-003 | Mọi khách bị tính chung một IP khi trang render trên server; quá 100 lượt xem sản phẩm mỗi phút là trang lỗi | Cao | Thử giới hạn tần suất qua web | Đã sửa, `fix(web)` |
| BUG-004 | Danh sách sản phẩm hiện chậm trên di động (LCP 6,32 s, NFR-02 yêu cầu 2,5 s) | Trung bình | Lighthouse | Đã sửa, `perf(web)` |
| BUG-005 | Footer nhảy khi nội dung trang sản phẩm, cửa hàng hiện ra (CLS tới 0,46) | Thấp | Lighthouse | Đã sửa, `fix(web)` |
| BUG-006 | 6 loại vấn đề truy cập trên 37 trang (mục 3.3) | Trung bình | axe | Đã sửa, `perf(web)` |
| BUG-007 | Log không có mã request, khác với mô tả ở doc 09 (NFR-14) | Thấp | Đối chiếu tài liệu với mã nguồn | Đã sửa, `feat(api)` |
| BUG-008 | Không seed được dữ liệu ở production; chưa có file Compose production dù doc 09 hướng dẫn dùng | Trung bình | Đối chiếu tài liệu với mã nguồn | Đã sửa, `feat(deploy)` |
| BUG-009 | API hoàn tiền và truy vấn của sandbox VNPay trả lỗi 99 | Trung bình | Thử trên sandbox | Chưa xử lý được, lỗi phía VNPay; có đường hoàn thủ công |
| BUG-010 | Đơn COD có một kiện bị hủy: khi kiện còn lại giao xong, khách thấy "Đang chờ hoàn", Admin thấy "Cần hoàn" số tiền của kiện đã hủy, dù khách chưa trả tiền kiện đó | Cao | Thử theo vai trò | Đã sửa, `fix(payments)` |
| BUG-011 | Kho còn ít hơn số trong giỏ thì nút giảm số lượng luôn báo lỗi, khách chỉ còn cách xóa sản phẩm | Trung bình | Thử theo vai trò | Đã sửa, `fix(web)` |
| BUG-012 | Tìm "ao" ra "Sách giao tiếp", "Bộ dao" trước cả áo | Trung bình | Thử theo vai trò | Đã sửa, `fix(search)` |
| BUG-013 | Admin và Seller gõ không dấu thì không tìm thấy sản phẩm, người dùng, cửa hàng | Trung bình | Thử theo vai trò | Đã sửa, `fix(search)` |
| BUG-014 | Số liệu tổng quan của Admin chậm tới 5 phút, hồ sơ người bán mới không hiện | Thấp | Thử theo vai trò | Đã sửa, còn 30 giây |
| BUG-015 | Kiện hàng và thanh toán đang chờ đều ghi "Chờ duyệt"; nhiều chỗ lộ mã tiếng Anh như PENDING, HIDDEN | Thấp | Thử theo vai trò | Đã sửa, `fix(web)` |
| BUG-016 | Bộ lọc đơn hàng và thông báo không bấm được bằng bàn phím; nút chọn sao khi sửa đánh giá không có tên; lỗi mã giảm giá cũ không mất khi chọn mã khác | Thấp | Thử theo vai trò | Đã sửa, `fix(web)` |
| BUG-017 | Bấm vào thông báo đơn hàng, thanh toán, duyệt hồ sơ người bán không mở trang nào | Trung bình | Người dùng báo | Đã sửa, `fix(web)` |
| BUG-018 | Thống kê và báo cáo chia ngày theo UTC: đơn hoàn tất trước 7 giờ sáng bị tính vào hôm trước. Mục "30 ngày" của Admin lấy 31 ngày | Trung bình | Đọc lại mã nguồn | Đã sửa, `fix(stats)` |
| BUG-019 | Mở lại trình duyệt với nhiều tab thì có thể bị đăng xuất khỏi mọi thiết bị, vì các tab cùng refresh bằng một cookie | Trung bình | Doc 11 mục 9, tái hiện bằng test | Đã sửa, `fix(auth)` |
| BUG-020 | Dò mật khẩu từ nhiều IP không bị chặn | Trung bình | Doc 19 mục 6.3 | Đã sửa, `fix(auth)` |
| BUG-021 | Seed nhận mật khẩu mẫu công khai cho database dùng chung | Cao | Rà soát trước khi triển khai | Đã sửa, `fix(api)` |
| BUG-022 | Khách chưa đăng nhập mở trang nào cũng gọi `/auth/refresh` và nhận lỗi 401 | Thấp | Đọc log | Đã sửa, `fix(web)` |
| BUG-023 | Mỗi lượt mở `/products` ghi một lỗi `Date.now()` kèm stack trace vào log của web (trang vẫn chạy đúng) | Thấp | Đọc log | Đã sửa, `fix(web)` |

## 5. Triển khai và sao lưu

- **Cấu hình production** chạy thử trên một máy, sau Caddy với HTTPS tự ký: 17/17 ca E2E đạt. Image Docker của bản production được build và khởi động thành công trên GitHub Actions (`security.yml`, PR #27): HTTPS hoạt động, HTTP được chuyển sang HTTPS, Swagger đã tắt.
- **Khôi phục từ bản sao lưu:** 10.036 sản phẩm và toàn bộ 29 bảng khôi phục trong 0,7 giây, số dòng từng bảng khớp bản gốc. File hỏng bị từ chối trước khi đụng tới dữ liệu.

## 6. Mức đáp ứng yêu cầu phi chức năng

| Mã | Ngưỡng | Kết quả | Kết luận |
|----|--------|---------|----------|
| NFR-01 | p95 < 500 ms với 10.000 sản phẩm | 21,0 ms (100 người dùng), 62,2 ms (200 người dùng) | Đạt |
| NFR-02 | LCP < 2,5 s ở trang chủ, danh sách | 2,00 s và 2,42 s khi giới hạn mạng thật; 0,92 s và 2,96 s theo ước tính | Đạt theo cách đo thật; cách ước tính chưa đạt ở trang danh sách (máy local) |
| NFR-03 | bcrypt ≥ 10; không trả `password_hash` | bcrypt 10; quét phản hồi của 134 endpoint | Đạt |
| NFR-04 | Validate đầu vào, SQL tham số hóa | 19.336 request sinh tự động không gây lỗi 500; sqlmap không chèn được | Đạt |
| NFR-05 | Secret trong biến môi trường | Không có khóa thật trong lịch sử git | Đạt |
| NFR-06 | Rate limit, Helmet, CORS | Lần đăng nhập thứ 11 bị chặn; origin lạ bị chặn | Đạt |
| NFR-07 | Kiểm tra quyền sở hữu | `security` #3, IT-05, IT-15, `commerce-challenger` 7 | Đạt |
| NFR-08 | Đặt hàng trong một transaction | IT-07, IT-08; 100 khách tranh 10 sản phẩm bán đúng 10 | Đạt |
| NFR-09 | Responsive từ 360 px | E2E-09 | Đạt (giả lập) |
| NFR-10 | TypeScript strict, lint | CI | Đạt |
| NFR-11 | Coverage service ≥ 70% | 76,4% (unit), 93,2% (gộp) | Đạt |
| NFR-12 | Một lệnh `docker compose up` | Job E2E của CI dựng bằng Compose | Đạt, nên thử thêm trên một máy mới |
| NFR-13 | Chrome, Edge, Firefox | Chromium, Edge 159, Firefox 159 đều đạt E2E | Đạt |
| NFR-14 | Log có cấu trúc, health check | JSON kèm mã request | Đạt |
| NFR-15 | Swagger tự sinh | `/api/docs`, 135 endpoint | Đạt |

## 7. Chạy lại

```bash
cd apps/api && npm test && npm run test:e2e     # unit, integration (database marketplace_test)
cd e2e && npm test                              # E2E, xem e2e/README.md
cd perf && npm run load && npm run lighthouse   # hiệu năng, xem perf/README.md
```
