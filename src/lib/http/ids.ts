import { z } from 'zod';

/** Record ids are UUIDs: anything else is answered "not found" before it reaches the database. */
export const isUuid = (s: string | undefined | null): s is string =>
  typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/**
 * A real calendar date (YYYY-MM-DD) in a sensible range: rejects 2026-02-31, bad
 * shapes, and placeholder years like 1899/1900 that broken date code produces.
 */
export const isRealDate = (s: string) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const year = Number(s.slice(0, 4));
  if (year < 1970 || year > 2200) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** For request schemas: a real date, or a clear message. */
export const realDate = z.string().refine(isRealDate, 'Enter a real date (YYYY-MM-DD).');
