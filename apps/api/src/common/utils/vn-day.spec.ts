import { endOfVnDay, startOfVnDay, vnDay, vnTimestamp } from './vn-day';

describe('vn-day', () => {
  it('should put an early-morning order in the Vietnamese day, not the UTC day', () => {
    // 06:30 ngày 20/12 ở Việt Nam là 23:30 ngày 19/12 theo UTC.
    const early = new Date('2026-12-19T23:30:00Z');
    expect(vnDay(early)).toBe('2026-12-20');
    expect(vnTimestamp(early)).toBe('2026-12-20 06:30:00');
  });

  it('should cover exactly one Vietnamese day', () => {
    const start = startOfVnDay('2026-12-20');
    const end = endOfVnDay('2026-12-20');
    expect(start.toISOString()).toBe('2026-12-19T17:00:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(24 * 60 * 60 * 1000 - 1);
  });
});
