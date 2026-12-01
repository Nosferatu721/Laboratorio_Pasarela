import { describe, expect, it } from 'vitest';
import { fechaDeunaASql, hoyEcuador, isoEcuador, sqlAIso } from '../src/domain/fechas';

describe('fechas en hora de Ecuador', () => {
  it('hoy usa -05:00 aunque en UTC ya sea el día siguiente', () => {
    // 2026-12-01 02:30 UTC = 2026-11-30 21:30 en Ecuador (el caso de fecha_pago en lambda-recaudos)
    expect(hoyEcuador(new Date('2026-12-01T02:30:00Z'))).toBe('2026-11-30');
    expect(hoyEcuador(new Date('2026-12-01T05:00:00Z'))).toBe('2026-12-01');
  });

  it('convierte entre SQL e ISO con offset', () => {
    expect(sqlAIso('2026-12-07 23:59:59')).toBe('2026-12-07T23:59:59-05:00');
    expect(sqlAIso(null)).toBeNull();
    expect(isoEcuador(new Date('2026-12-01T02:30:00Z'))).toBe('2026-11-30T21:30:00-05:00');
  });

  it('interpreta las fechas de DEUNA (en-US, 12 h)', () => {
    expect(fechaDeunaASql('9/30/2025, 12:57:55 PM')).toBe('2025-09-30 12:57:55');
    expect(fechaDeunaASql('6/24/2024, 4:10:58 PM')).toBe('2024-06-24 16:10:58');
    expect(fechaDeunaASql('1/2/2026, 12:05:00 AM')).toBe('2026-01-02 00:05:00');
    expect(fechaDeunaASql('fecha rara')).toBeNull();
    expect(fechaDeunaASql(undefined)).toBeNull();
  });
});
