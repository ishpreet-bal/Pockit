import { describe, expect, it } from 'vitest';
import { isRealDate, realDate } from './ids';

describe('isRealDate', () => {
  it('accepts real dates, including leap days and month ends', () => {
    for (const d of ['2026-11-18', '2028-02-29', '2026-01-31', '2026-12-31', '1970-01-01']) expect(isRealDate(d)).toBe(true);
  });
  it('rejects days that do not exist', () => {
    for (const d of ['2026-02-29', '2026-02-31', '2026-04-31', '2026-13-01', '2026-00-10', '2026-11-00']) expect(isRealDate(d)).toBe(false);
  });
  it('rejects empty, malformed and placeholder dates (the 1899 bug)', () => {
    for (const d of ['', ' ', '1899-11-30', '1900-01-01', '0000-00-00', '2026-1-5', '18/11/2026', 'null', '2026-11-18T00:00:00Z', '3000-01-01']) expect(isRealDate(d)).toBe(false);
  });
  it('the request schema says why', () => {
    const r = realDate.safeParse('1899-11-30');
    expect(r.success).toBe(false);
    expect(realDate.safeParse('2026-11-18').success).toBe(true);
  });
});
