import { describe, expect, it } from 'vitest';
import { calcularRango, calcularResumen, validarMonto } from '../src/domain/resumen';
import { plan } from './ayudas';

const HOY = '2026-11-27'; // el "hoy" del boceto

describe('calcularResumen (escenarios del boceto)', () => {
  it('mora: 5 pagadas, 2 cuotas vencidas', () => {
    const r = calcularResumen(plan(5), HOY);
    expect(r.vencido).toBe(4474);
    expect(r.cuotasVencidas).toBe(2);
    expect(r.proximaCuota).toEqual({ numero: 8, fecha: '2026-12-04', valor: 2237 });
    expect(r.saldoTotal).toBe(17896);
    expect(r.cuotasPendientes).toBe(8);
    expect(r.rango).toEqual({ minimo: 200, maximo: 17896 });
  });

  it('al día: 7 pagadas, nada vencido', () => {
    const r = calcularResumen(plan(7), HOY);
    expect(r.vencido).toBe(0);
    expect(r.proximaCuota?.valor).toBe(2237);
    expect(r.saldoTotal).toBe(13422);
  });

  it('saldo bajo: quedan $1,50 y el mínimo baja a $0,01', () => {
    const cuotas = plan(12);
    const ultima = cuotas[12]!;
    ultima.abonadoInteres = ultima.interes;
    ultima.abonadoCapital = ultima.capital - 150;
    const r = calcularResumen(cuotas, HOY);
    expect(r.saldoTotal).toBe(150);
    expect(r.proximaCuota?.valor).toBe(150);
    expect(r.rango).toEqual({ minimo: 1, maximo: 150 });
  });

  it('pagado: sin saldo ni rango', () => {
    const r = calcularResumen(plan(13), HOY);
    expect(r.saldoTotal).toBe(0);
    expect(r.proximaCuota).toBeNull();
    expect(r.rango).toBeNull();
  });

  it('una cuota que vence hoy cuenta como vencida', () => {
    const r = calcularResumen(plan(5), '2026-11-06'); // fecha de la cuota 6
    expect(r.cuotasVencidas).toBe(1);
  });
});

describe('validarMonto', () => {
  it('aplica mínimo $2,00 y máximo el saldo', () => {
    const rango = calcularRango(17896);
    expect(validarMonto(200, rango)).toBeNull();
    expect(validarMonto(17896, rango)).toBeNull();
    expect(validarMonto(199, rango)).toMatch(/mínimo/);
    expect(validarMonto(17897, rango)).toMatch(/máximo/);
    expect(validarMonto(22.5, rango)).toMatch(/entero/);
  });

  it('con saldo menor a $2,00 permite desde $0,01', () => {
    const rango = calcularRango(150);
    expect(validarMonto(1, rango)).toBeNull();
    expect(validarMonto(150, rango)).toBeNull();
    expect(validarMonto(151, rango)).toMatch(/máximo/);
  });

  it('sin saldo rechaza todo', () => {
    expect(validarMonto(100, calcularRango(0))).toMatch(/saldo/);
  });
});
