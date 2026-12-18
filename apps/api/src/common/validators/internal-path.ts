/**
 * Đường dẫn nội bộ của frontend: bắt đầu bằng đúng một dấu `/`, không phải `//`
 * hay `/\` (trình duyệt hiểu hai dạng này là URL sang tên miền khác), không có
 * khoảng trắng hay ký tự điều khiển. Khớp ràng buộc CHECK `^/([^/\\].*)?$`
 * trong database (migration admin_tools).
 */
export const INTERNAL_PATH_PATTERN = /^\/(?![/\\])[^\s\p{Cc}]*$/u;

export const INTERNAL_PATH_MESSAGE =
  'phải là đường dẫn nội bộ bắt đầu bằng "/", ví dụ /products?categorySlug=sach';
