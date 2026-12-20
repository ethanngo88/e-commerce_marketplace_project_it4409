/**
 * Định dạng response chung của backend (docs/05_API_Documentation.md mục 1.4, 1.5).
 */

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  [key: string]: unknown;
}

interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

interface ApiFailure {
  success: false;
  error: ApiErrorBody;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

/** Kết quả của các endpoint danh sách có phân trang. */
export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}
