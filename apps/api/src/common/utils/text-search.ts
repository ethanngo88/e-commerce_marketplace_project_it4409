import { Prisma, type PrismaClient } from '../../generated/prisma/client';

/** Số bản ghi tối đa lấy thêm nhờ tìm không dấu ở các danh sách quản trị. */
const MAX_UNACCENTED_MATCHES = 1_000;

/** Escape ký tự wildcard của PostgreSQL LIKE (`\`, `%`, `_`). */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** Chuỗi đã có dấu tiếng Việt, kể cả "đ" (NFD không tách được). */
export function hasDiacritics(text: string): boolean {
  return /[\u0300-\u036fđĐ]/.test(text.normalize('NFD'));
}

/**
 * Cột chứa từ khóa, không phân biệt hoa thường và dấu tiếng Việt. Hàm `f_unaccent` tạo ở
 * migration đầu tiên (doc 04 mục 7).
 */
export function containsUnaccented(column: Prisma.Sql, term: string) {
  const pattern = `%${escapeLikePattern(term)}%`;
  return Prisma.sql`f_unaccent(lower(${column})) LIKE f_unaccent(lower(${pattern})) ESCAPE '\\'`;
}

/**
 * Như `containsUnaccented`, nhưng từ khóa phải nằm ở đầu một từ: tìm "ao" ra "Áo thun",
 * không ra "Sách giao tiếp" hay "Bộ dao". Trigram index dùng được cho biểu thức chính quy,
 * nên không thêm điều kiện LIKE: thêm thì mỗi dòng phải bỏ dấu hai lần và chậm gấp đôi.
 * Ký tự đặc biệt được escape sau khi bỏ dấu, vì `unaccent` có thể sinh ra ký tự đặc biệt
 * mới (ví dụ ngoặc toàn khổ thành ngoặc thường).
 */
export function wordStartsWithUnaccented(column: Prisma.Sql, term: string) {
  return Prisma.sql`f_unaccent(lower(${column})) ~ (
    CASE WHEN f_unaccent(lower(${term})) ~ '^\\w' THEN '\\m' ELSE '' END
    || regexp_replace(f_unaccent(lower(${term})), '([^[:alnum:]])', '\\\\\\1', 'g')
  )`;
}

/**
 * Id của các dòng có cột chứa từ khóa khi bỏ dấu. Prisma không gọi được `f_unaccent` trong
 * `where`, nên các danh sách quản trị nối thêm `{ id: { in: … } }` vào điều kiện `contains`
 * sẵn có. Từ khóa đã có dấu thì `contains` là đủ và chính xác hơn.
 */
export async function findIdsIgnoringAccents(
  prisma: Pick<PrismaClient, '$queryRaw'>,
  term: string,
  source: {
    from: Prisma.Sql;
    id: Prisma.Sql;
    createdAt: Prisma.Sql;
    columns: Prisma.Sql[];
  },
): Promise<string[]> {
  if (hasDiacritics(term)) {
    return [];
  }
  const matches = Prisma.join(
    source.columns.map((column) => containsUnaccented(column, term)),
    ' OR ',
  );
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT ${source.id} AS id
    FROM ${source.from}
    WHERE ${matches}
    ORDER BY ${source.createdAt} DESC
    LIMIT ${MAX_UNACCENTED_MATCHES}
  `);
  return rows.map((row) => row.id);
}
