import { csvCell, toCsv } from './csv';

describe('csv', () => {
  it('should quote strings and escape double quotes', () => {
    expect(csvCell('Áo "basic", size M')).toBe('"Áo ""basic"", size M"');
    expect(csvCell('dòng 1\r\ndòng 2')).toBe('"dòng 1\r\ndòng 2"');
  });

  it('should keep numbers bare and empty values empty', () => {
    expect(csvCell(149000)).toBe('149000');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
  });

  it.each([
    '=HYPERLINK("http://evil")',
    '+1+1',
    '-2+3',
    '@SUM(A1)',
    '\tx',
    '\rx',
  ])('should neutralise formula-like text %j', (value) => {
    expect(csvCell(value).startsWith(`"'`)).toBe(true);
  });

  it('should start with a UTF-8 BOM and use CRLF line endings', () => {
    const csv = toCsv(['Mã', 'Tổng'], [['SO-1', 100]]).toString('utf8');
    expect(csv).toBe('\uFEFF"Mã","Tổng"\r\n"SO-1",100\r\n');
  });
});
