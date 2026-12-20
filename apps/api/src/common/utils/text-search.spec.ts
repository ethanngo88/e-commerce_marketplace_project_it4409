import { escapeLikePattern, hasDiacritics } from './text-search';

describe('text search', () => {
  it('should escape LIKE wildcards and backslashes', () => {
    expect(escapeLikePattern('100%_cotton\\a')).toBe('100\\%\\_cotton\\\\a');
  });

  it('should detect Vietnamese diacritics, including đ', () => {
    expect(hasDiacritics('Áo thun')).toBe(true);
    expect(hasDiacritics('đen')).toBe(true);
    expect(hasDiacritics('ao thun 100%')).toBe(false);
  });
});
