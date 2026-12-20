/**
 * Hàm cho `@Transform` của các DTO. Giá trị sai kiểu được trả lại nguyên vẹn để bước
 * validate phía sau báo lỗi, thay vì bị đổi âm thầm.
 */

export function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Như `trimString`, chuỗi rỗng coi như không gửi. */
export function trimOptional(value: unknown): unknown {
  const trimmed = trimString(value);
  return trimmed === '' ? undefined : trimmed;
}

/** Như `trimString`, chuỗi rỗng nghĩa là xóa giá trị. */
export function trimNullable(value: unknown): unknown {
  const trimmed = trimString(value);
  return trimmed === '' ? null : trimmed;
}

export function parseOptionalNumber(value: unknown): unknown {
  const trimmed = trimOptional(value) ?? undefined;
  return typeof trimmed === 'string' ? Number(trimmed) : trimmed;
}

export function parseIntWithDefault(value: unknown, fallback: number): unknown {
  const trimmed = trimOptional(value) ?? fallback;
  return typeof trimmed === 'string' && /^-?\d+$/.test(trimmed)
    ? Number(trimmed)
    : trimmed;
}

export function parseOptionalBoolean(value: unknown): unknown {
  const trimmed = trimOptional(value) ?? undefined;
  if (typeof trimmed !== 'string') {
    return trimmed;
  }
  switch (trimmed.toLowerCase()) {
    case 'true':
    case '1':
      return true;
    case 'false':
    case '0':
      return false;
    default:
      return value;
  }
}
