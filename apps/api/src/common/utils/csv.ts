export type CsvValue = string | number | null | undefined;

/**
 * Ô bắt đầu bằng các ký tự này bị Excel/Google Sheets hiểu là công thức
 * (CSV/formula injection, OWASP): thêm dấu `'` phía trước để luôn là chữ.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/** Một ô CSV theo RFC 4180: chuỗi luôn đặt trong ngoặc kép, số giữ nguyên. */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const text = FORMULA_TRIGGER.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Tạo file CSV: có BOM UTF-8 để Excel đọc đúng tiếng Việt, xuống dòng CRLF.
 */
export function toCsv(header: string[], rows: CsvValue[][]): Buffer {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}
