import { ArgumentMetadata } from '@nestjs/common';
import { AppException } from '../errors/error-codes';
import { MAX_INPUT_DEPTH, SafeInputPipe } from './safe-input.pipe';

describe('SafeInputPipe', () => {
  const pipe = new SafeInputPipe();
  const body: ArgumentMetadata = { type: 'body' };

  const detailsOf = (value: unknown, metadata = body) => {
    try {
      pipe.transform(value, metadata);
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getStatus()).toBe(400);
      return (error as AppException).details;
    }
    throw new Error('expected the pipe to reject the value');
  };

  const nested = (levels: number): unknown => {
    let value: unknown = 'x';
    for (let i = 0; i < levels; i++) value = [value];
    return value;
  };

  it('should return ordinary input unchanged, including Vietnamese and emoji', () => {
    const value = {
      name: 'Áo thun 👕',
      note: 'dòng 1\ndòng 2\t',
      variants: [{ price: 1000, attributes: { Màu: 'Đỏ' } }],
      empty: null,
    };

    expect(pipe.transform(value, body)).toBe(value);
    expect(pipe.transform(undefined, body)).toBeUndefined();
  });

  it.each([
    ['NUL character', 'a\0b'],
    ['lone high surrogate', 'a\ud800b'],
    ['lone low surrogate', 'a\udc00b'],
  ])('should reject a %s and name the field', (_name, text) => {
    expect(detailsOf({ items: [{ name: text }] })).toEqual([
      { field: 'items.0.name', message: 'Chứa ký tự không hợp lệ' },
    ]);
  });

  it('should reject unsafe object keys', () => {
    expect(detailsOf({ attributes: { 'a\0': 'x' } })).toEqual([
      { field: 'attributes', message: 'Chứa ký tự không hợp lệ' },
    ]);
  });

  it('should reject an unsafe route parameter by its name', () => {
    expect(detailsOf('\0', { type: 'param', data: 'slug' })).toEqual([
      { field: 'slug', message: 'Chứa ký tự không hợp lệ' },
    ]);
  });

  it('should accept the deepest allowed nesting and reject one level more', () => {
    expect(() => pipe.transform(nested(MAX_INPUT_DEPTH), body)).not.toThrow();
    expect(detailsOf(nested(MAX_INPUT_DEPTH + 1))).toEqual([
      { field: '0.0.0.0', message: 'Dữ liệu lồng quá nhiều cấp' },
    ]);
  });

  it('should reject 20,000 nested levels without overflowing the stack', () => {
    expect(detailsOf({ email: nested(20_000) })).toEqual([
      { field: 'email.0.0.0', message: 'Dữ liệu lồng quá nhiều cấp' },
    ]);
  });

  it('should not inspect values created by server-side decorators', () => {
    const file = { buffer: '\0' };
    expect(pipe.transform(file, { type: 'custom' })).toBe(file);
  });
});
