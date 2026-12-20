/**
 * Chạy một lần khi máy chủ web khởi động.
 *
 * Trên gói miễn phí của Render, web và API cùng ngủ khi không có người dùng. Gọi API ngay
 * lúc web vừa thức để hai bên khởi động song song, thay vì đợi lượt xem đầu tiên mới bắt
 * đầu đánh thức API (docs/09 mục 6.6).
 */
export function register(): void {
  const target = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");
  if (target && process.env.NEXT_RUNTIME === "nodejs") {
    fetch(`${target}/api/health`, { cache: "no-store" }).catch(() => {
      // Chỉ để đánh thức; trang sẽ tự báo lỗi nếu API thật sự hỏng.
    });
  }
}
