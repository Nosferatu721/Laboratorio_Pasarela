import { describe, expect, it } from 'vitest';
import { crearReferencia, esReferencia } from '../src/domain/referencia';

const AHORA = new Date('2026-11-30T21:00:00-05:00');

describe('referencia DEUNA', () => {
  it('arma DN + crédito + C + consecutivo + T + sello base 36', () => {
    const ref = crearReferencia(1043, 1, AHORA);
    expect(ref).toMatch(/^DN1043C1T[0-9A-Z]+$/);
    expect(ref.length).toBeLessThanOrEqual(36);
    expect(esReferencia(ref)).toBe(true);
  });

  it('cambia con el tiempo: no se repite al recrear la BD', () => {
    const despues = new Date(AHORA.getTime() + 1000);
    expect(crearReferencia(1043, 1, AHORA)).not.toBe(crearReferencia(1043, 1, despues));
  });

  it('el caso más largo cabe en el límite de DEUNA (36)', () => {
    expect(crearReferencia(123456789, 99999, AHORA).length).toBeLessThanOrEqual(36);
  });

  it('rechaza formatos ajenos o inyecciones', () => {
    expect(esReferencia('DN1043C1')).toBe(false);
    expect(esReferencia("DN1043C1T1' OR 1=1")).toBe(false);
    expect(() => crearReferencia(1234567890, 1, AHORA)).toThrow();
    expect(() => crearReferencia(1, 123456, AHORA)).toThrow();
  });
});
