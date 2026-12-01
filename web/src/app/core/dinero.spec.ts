import { codigoLegible, enmascararCedula, fechaCorta, fechaLarga, formatear, leerMonto, reloj } from './dinero';

describe('leerMonto (campo «Valor a pagar»)', () => {
  it('acepta coma o punto decimal y separadores de miles', () => {
    expect(leerMonto('22,37')).toBe(2237);
    expect(leerMonto('22.37')).toBe(2237);
    expect(leerMonto('2')).toBe(200);
    expect(leerMonto('1,5')).toBe(150);
    expect(leerMonto('1.234,50')).toBe(123450);
    expect(leerMonto('1,234.50')).toBe(123450);
    expect(leerMonto(' $ 44,74 ')).toBe(4474);
  });

  it('no usa coma flotante (0,29 * 100 = 28.999…)', () => {
    expect(leerMonto('0,29')).toBe(29);
    expect(leerMonto('1,13')).toBe(113);
  });

  it('vacío es null; inválido es NaN', () => {
    expect(leerMonto('')).toBeNull();
    expect(leerMonto('   ')).toBeNull();
    expect(leerMonto('22,375')).toBeNaN();
    expect(leerMonto('abc')).toBeNaN();
    expect(leerMonto('-5')).toBeNaN();
  });
});

describe('formatos', () => {
  it('formatea centavos como dólares de Ecuador', () => {
    expect(formatear(2237)).toMatch(/22,37/);
    expect(formatear(0)).toMatch(/0,00/);
  });

  it('enmascara la cédula', () => {
    expect(enmascararCedula('9900001043')).toBe('99•••••043');
  });

  it('fechas en hora de Ecuador y 24 h', () => {
    expect(fechaLarga('2026-12-01T05:37:00Z')).toMatch(/^1 dic 2026,? 00:37$/);
    expect(fechaCorta('2026-12-07')).toBe('7 dic');
  });

  it('reloj y código', () => {
    expect(reloj(161)).toBe('02:41');
    expect(reloj(-5)).toBe('00:00');
    expect(codigoLegible('153204')).toBe('153 204');
  });
});
