import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const { pickCanada, readCanada, readUs, usAreas } = await import('./prices');
const { fromGoogle, fromOsrm } = await import('./routing');

const meta = { object: { dimension: [
  { dimensionPositionId: 1, dimensionNameEn: 'Geography', member: [
    { memberId: 2, memberNameEn: 'Canada' }, { memberId: 9, memberNameEn: 'Toronto, Ontario' }, { memberId: 15, memberNameEn: 'Montréal, Quebec' },
  ] },
  { dimensionPositionId: 2, dimensionNameEn: 'Type of fuel', member: [
    { memberId: 1, memberNameEn: 'Regular unleaded gasoline at full service filling stations' },
    { memberId: 2, memberNameEn: 'Regular unleaded gasoline at self service filling stations' },
    { memberId: 4, memberNameEn: 'Premium unleaded gasoline at self service filling stations' },
    { memberId: 6, memberNameEn: 'Diesel fuel at self service filling stations' },
  ] },
] } };

describe('Canada (Statistics Canada)', () => {
  it('picks the nearest city and self-serve regular', () => {
    expect(pickCanada(meta, { lat: 43.59, lon: -79.64 }, 'regular')).toEqual({ coordinate: '9.2.0.0.0.0.0.0.0.0', area: 'Toronto' });
  });
  it('matches accented names and other fuels', () => {
    expect(pickCanada(meta, { lat: 45.5, lon: -73.6 }, 'diesel')).toEqual({ coordinate: '15.6.0.0.0.0.0.0.0.0', area: 'Montreal' });
  });
  it('uses the Canada average far from any listed city', () => {
    expect(pickCanada(meta, { lat: 56.7, lon: -111.4 }, 'premium')?.area).toBe('Canada');
  });
  it('reads cents per litre into dollars', () => {
    const p = readCanada({ object: { vectorDataPoint: [{ refPer: '2026-09-01', value: 152.3 }] } }, 'Toronto', 'regular');
    expect(p).toMatchObject({ perLitre: 1.52, currency: 'CAD', period: '2026-09-01', frequency: 'monthly' });
  });
  it('ignores a missing value', () => {
    expect(readCanada({ object: { vectorDataPoint: [{ refPer: '2026-09-01', value: null }] } }, 'Toronto', 'regular')).toBeNull();
  });
});

describe('United States (EIA)', () => {
  it('looks from city to state to region to country', () => {
    expect(usAreas({ lat: 37.8, lon: -122.4, region: 'California' }).map((a) => a.code)).toEqual(['Y05SF', 'SCA', 'R50', 'NUS']);
    expect(usAreas({ lat: 36.1, lon: -86.8, region: 'Tennessee' }).map((a) => a.code)).toEqual(['R20', 'NUS']);
  });
  it('converts $/gallon to $/litre and prefers the most local series', () => {
    const p = readUs({ response: { data: [
      { period: '2026-11-09', duoarea: 'SCA', value: '4.731' }, { period: '2026-11-09', duoarea: 'NUS', value: 3.1 },
    ] } }, usAreas({ lat: 36.7, lon: -119.8, region: 'CA' }), 'regular');
    expect(p).toMatchObject({ area: 'California', currency: 'USD', perLitre: 1.25, frequency: 'weekly' });
  });
});

describe('routes', () => {
  it('reads tolls and highways from OSRM road classes', () => {
    const r = fromOsrm({ code: 'Ok', routes: [{ distance: 50_000, duration: 2400, geometry: '_p~iF~ps|U_ulLnnqC', legs: [{ steps: [{ intersections: [{ classes: ['motorway', 'toll'] }, {}] }] }] }] });
    expect(r).toMatchObject({ distanceKm: 50, tolls: true, highways: true, tollCost: null });
  });
  it('reads Google toll prices', () => {
    const r = fromGoogle({ routes: [{ distanceMeters: 80_000, duration: '3600s', staticDuration: '3300s', polyline: { encodedPolyline: '_p~iF~ps|U' },
      travelAdvisory: { tollInfo: { estimatedPrice: [{ currencyCode: 'CAD', units: '12', nanos: 450_000_000 }] } } }] });
    expect(r.tolls).toBe(true);
    expect(r.tollCost).toEqual({ amount: 12.45, currency: 'CAD' });
    expect(r.durationMin).toBe(55);
  });
  it('a Google route without tollInfo has no tolls', () => {
    expect(fromGoogle({ routes: [{ distanceMeters: 1000, duration: '60s', polyline: { encodedPolyline: '_p~iF~ps|U' } }] }).tolls).toBe(false);
  });
});
