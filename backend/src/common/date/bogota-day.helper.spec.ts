import { describe, expect, it } from 'vitest';
import { daysBetweenDayKeys, getBogotaDayKey } from './bogota-day.helper.js';

describe('bogota-day.helper', () => {
  it('usa la fecha calendario de Bogotá aunque el servidor esté en UTC', () => {
    // 2026-12-05 02:00 UTC = 2026-12-04 21:00 en Bogotá (UTC-5).
    expect(getBogotaDayKey(new Date('2026-12-05T02:00:00.000Z'))).toBe('2026-12-04');
  });

  it('calcula la diferencia en días calendario', () => {
    expect(daysBetweenDayKeys('2026-12-04', '2026-12-05')).toBe(1);
    expect(daysBetweenDayKeys('2026-12-04', '2026-12-04')).toBe(0);
    expect(daysBetweenDayKeys('2026-12-05', '2026-12-04')).toBe(-1);
  });
});
