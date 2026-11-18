import { afterEach, describe, expect, it, vi } from 'vitest';
import { distinctVersions, makes, models, vehicle, versions, years } from './vehicles';
import data from './vehicles-data.json';
import meta from './vehicles-meta.json';
import { estimateTrip } from './fuel';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('bundled EPA catalogue', () => {
  it('has current models and valid consumption with unique IDs', () => {
    expect(meta.count).toBe(data.length);
    expect(meta.maxYear).toBeGreaterThanOrEqual(2026);
    expect(new Set(data.map((r) => r[0])).size).toBe(data.length);
    expect(data.every((r) => Number(r[r[7] === 'E' ? 8 : 5]) > 0 && Number(r[r[7] === 'E' ? 9 : 6]) > 0)).toBe(true);
  });
  it('selects a recent gasoline car without making any provider calls', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-03'));
    const fetch = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    expect(await years()).toContain(2026);
    expect(await makes(2025)).toContain('Toyota');
    expect(await models(2025, 'Toyota')).toContain('Corolla');
    const options = await versions(2025, 'Toyota', 'Corolla');
    const car = await vehicle(options[0]!.id);
    expect(car).toMatchObject({ year: 2025, make: 'Toyota', model: 'Corolla', electric: false });
    expect(car!.detail).toMatch(/Wheel Drive/);
    expect(estimateTrip({ distanceKm: 100, durationMin: 60, price: 1.55, efficiency: car! }).cost).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('has real electric ratings rather than treating MPGe as gasoline', async () => {
    const modelsForTesla = await models(2024, 'Tesla');
    const model = modelsForTesla.find((m) => m.startsWith('Model 3'))!;
    expect(model).toBeTruthy();
    const options = await versions(2024, 'Tesla', model);
    const car = await vehicle(options[0]!.id);
    expect(car?.electric).toBe(true);
    expect(car?.city).toBeGreaterThan(5);
    expect(car?.city).toBeLessThan(50);
  });
  it('rejects unsupported live fuel types instead of pricing hydrogen as gasoline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: '999999', year: '2028', make: 'Example', model: 'Hydrogen', fuelType1: 'Hydrogen' }) }));
    expect(await vehicle(999999)).toBeNull();
  });
});

describe('distinctVersions', () => {
  const car = (id: number, detail: string, city: number, highway: number) => ({ id, year: 2026, make: 'Mazda', model: '3', detail, city, highway, electric: false, fuel: 'regular' as const, vehicleClass: 'Compact' });
  it('shows the very same car once', () => {
    expect(distinctVersions([car(1, '2.5L · 4 cyl', 8, 6), car(2, '2.5L · 4 cyl', 8, 6)])).toEqual([{ id: 1, detail: '2.5L · 4 cyl' }]);
  });
  it('tells apart look-alikes by their fuel use instead of listing the same label twice', () => {
    const r = distinctVersions([car(1, '2.5L · 4 cyl', 10.23, 7.35), car(2, '2.5L · 4 cyl', 9.05, 6.92)]);
    expect(r.map((x) => x.detail)).toEqual(['2.5L · 4 cyl · 9.1 L/100 km city', '2.5L · 4 cyl · 10.2 L/100 km city']);
    expect(new Set(r.map((x) => x.detail)).size).toBe(2);
  });
  it('no model in the bundled data lists the same label twice', async () => {
    const rows = data as unknown as [number, number, string, string][];
    const models = new Set(rows.map((r) => `${r[1]}|${r[2]}|${r[3]}`));
    let worst = 0;
    for (const key of [...models].slice(0, 4000)) {
      const [y, mk, md] = key.split('|');
      const v = await versions(Number(y), mk!, md!);
      worst = Math.max(worst, v.length - new Set(v.map((x) => x.detail)).size);
    }
    expect(worst).toBe(0);
  });
});
