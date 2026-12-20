import {
  parseIntWithDefault,
  parseOptionalBoolean,
  parseOptionalNumber,
  trimNullable,
  trimOptional,
  trimString,
} from './transforms';

describe('DTO transforms', () => {
  it.each([
    ['  a ', 'a', 'a', 'a'],
    ['   ', '', undefined, null],
    [undefined, undefined, undefined, undefined],
    [null, null, null, null],
    [{ $ne: 1 }, { $ne: 1 }, { $ne: 1 }, { $ne: 1 }],
  ])('trims %j', (value, plain, optional, nullable) => {
    expect(trimString(value)).toEqual(plain);
    expect(trimOptional(value)).toEqual(optional);
    expect(trimNullable(value)).toEqual(nullable);
  });

  it.each([
    [undefined, 20],
    [null, 20],
    [' ', 20],
    [' 5 ', 5],
    ['-3', -3],
    [7, 7],
    ['1.5', '1.5'],
    ['abc', 'abc'],
  ])('parses integer %j as %j', (value, expected) => {
    expect(parseIntWithDefault(value, 20)).toEqual(expected);
  });

  it.each([
    [undefined, undefined],
    [null, undefined],
    ['', undefined],
    ['4.5', 4.5],
    ['abc', NaN],
    [3, 3],
  ])('parses number %j as %j', (value, expected) => {
    expect(parseOptionalNumber(value)).toEqual(expected);
  });

  it.each([
    [undefined, undefined],
    [null, undefined],
    ['', undefined],
    [true, true],
    ['TRUE', true],
    ['0', false],
    ['maybe', 'maybe'],
  ])('parses boolean %j as %j', (value, expected) => {
    expect(parseOptionalBoolean(value)).toEqual(expected);
  });
});
