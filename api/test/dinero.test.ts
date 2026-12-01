import { describe, expect, it } from 'vitest';
import { aCentavos, aDecimal, aNumero } from '../src/domain/dinero';

describe('aCentavos', () => {
  it('convierte los DECIMAL que devuelve mysql2 (texto)', () => {
    expect(aCentavos('22.37')).toBe(2237);
    expect(aCentavos('0.00')).toBe(0);
    expect(aCentavos('1.5')).toBe(150);
    expect(aCentavos('290.81')).toBe(29081);
    expect(aCentavos('22.37000')).toBe(2237);
    expect(aCentavos('-1.50')).toBe(-150);
  });

  it('convierte los number de DEUNA sin errores de coma flotante', () => {
    expect(aCentavos(0.15)).toBe(15);
    expect(aCentavos(22.37)).toBe(2237);
    expect(aCentavos(0.1 + 0.2)).toBe(30);
    expect(aCentavos(1.005 * 1000)).toBe(100500);
  });

  it('rechaza más de 2 decimales y textos inválidos', () => {
    expect(() => aCentavos('22.375')).toThrow();
    expect(() => aCentavos(22.375)).toThrow();
    expect(() => aCentavos('22,37')).toThrow();
    expect(() => aCentavos('abc')).toThrow();
    expect(() => aCentavos(Number.NaN)).toThrow();
  });

  it('el bug de lambda-recaudos no puede ocurrir: se suma en enteros', () => {
    expect(aCentavos('0.00000') + aCentavos(22.37)).toBe(2237);
  });
});

describe('aDecimal / aNumero', () => {
  it('formatea centavos para SQL y DEUNA', () => {
    expect(aDecimal(2237)).toBe('22.37');
    expect(aDecimal(5)).toBe('0.05');
    expect(aDecimal(0)).toBe('0.00');
    expect(aDecimal(-150)).toBe('-1.50');
    expect(aNumero(2237)).toBe(22.37);
  });

  it('rechaza centavos no enteros', () => {
    expect(() => aDecimal(22.5)).toThrow();
  });
});
