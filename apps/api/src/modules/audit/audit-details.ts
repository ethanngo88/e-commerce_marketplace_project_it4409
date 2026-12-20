/** Khóa có tên như thế này không bao giờ được ghi vào nhật ký. */
const SECRET_KEY_PATTERN = /pass(word)?|secret|token|otp|signature|hash/i;
const MAX_STRING_LENGTH = 300;
const MAX_ARRAY_ITEMS = 50;
const MAX_DEPTH = 4;
/** Kích thước tối đa của cột `details` sau khi chuyển JSON. */
export const MAX_DETAILS_BYTES = 4096;

/**
 * Làm sạch body/query trước khi ghi vào `admin_audit_logs.details`:
 * bỏ khóa nhạy cảm, cắt chuỗi dài và mảng dài, giới hạn độ sâu.
 */
export function sanitizeAuditDetails(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return value ?? null;
  }
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH
      ? `${value.slice(0, MAX_STRING_LENGTH)}…`
      : value;
  }
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return typeof value === 'bigint' ? value.toString() : value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (depth >= MAX_DEPTH) {
    return '[…]';
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeAuditDetails(item, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) {
      items.push(`… +${value.length - MAX_ARRAY_ITEMS}`);
    }
    return items;
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (SECRET_KEY_PATTERN.test(key)) {
        continue;
      }
      output[key] = sanitizeAuditDetails(item, depth + 1);
    }
    return output;
  }
  return null;
}

/** Trả `details` đã làm sạch; quá giới hạn kích thước thì chỉ ghi chú là đã cắt. */
export function buildAuditDetails(
  parts: Record<string, unknown>,
): Record<string, unknown> | null {
  const cleaned = sanitizeAuditDetails(parts) as Record<string, unknown>;
  const entries = Object.entries(cleaned).filter(
    ([, item]) =>
      item !== null &&
      item !== undefined &&
      !(typeof item === 'object' && Object.keys(item).length === 0),
  );
  if (entries.length === 0) {
    return null;
  }
  const result = Object.fromEntries(entries);
  const size = Buffer.byteLength(JSON.stringify(result), 'utf8');
  if (size > MAX_DETAILS_BYTES) {
    return { truncated: true, originalBytes: size };
  }
  return result;
}
