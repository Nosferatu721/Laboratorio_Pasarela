import { describe, expect, it } from 'vitest';
import { decidirCandado, repartirPago } from '../src/domain/reparto';
import { plan } from './ayudas';

describe('repartirPago', () => {
  it('pago parcial: primero el interés y luego el capital de la cuota más antigua', () => {
    const r = repartirPago(plan(5), 1000); // cuota 6: interés 180, capital 2057
    expect(r.abonos).toEqual([{ cuotaId: 106, numero: 6, interes: 180, capital: 820 }]);
    expect(r.excedente).toBe(0);
    expect(r.primeraPendiente).toEqual({ numero: 6, fechaPago: '2026-11-06' });
  });

  it('cuota exacta: la deja pagada y la siguiente queda como primera pendiente', () => {
    const r = repartirPago(plan(5), 2237);
    expect(r.abonos).toHaveLength(1);
    expect(r.abonos[0]!.interes + r.abonos[0]!.capital).toBe(2237);
    expect(r.primeraPendiente?.numero).toBe(7);
  });

  it('pago que cruza cuotas: lo que sobra pasa a la siguiente', () => {
    const r = repartirPago(plan(5), 2500);
    expect(r.abonos.map((a) => [a.numero, a.interes, a.capital])).toEqual([
      [6, 180, 2057],
      [7, 160, 103],
    ]);
    expect(r.primeraPendiente?.numero).toBe(7);
  });

  it('continúa una cuota a medio pagar respetando lo ya abonado', () => {
    const cuotas = plan(5);
    cuotas[5]!.abonadoInteres = 100; // le faltan 80 de interés
    const r = repartirPago(cuotas, 100);
    expect(r.abonos).toEqual([{ cuotaId: 106, numero: 6, interes: 80, capital: 20 }]);
  });

  it('pago total: abona todo, sin excedente, crédito pagado', () => {
    const r = repartirPago(plan(5), 8 * 2237);
    expect(r.abonos).toHaveLength(8);
    expect(r.excedente).toBe(0);
    expect(r.primeraPendiente).toBeNull();
    expect(decidirCandado(r)).toEqual({ accion: 'INACTIVAR', expiraEn: null });
  });

  it('pago mayor al saldo: el sobrante es excedente (va a devolución)', () => {
    const r = repartirPago(plan(12), 3000);
    expect(r.abonos).toHaveLength(1);
    expect(r.excedente).toBe(3000 - 2237);
    expect(r.primeraPendiente).toBeNull();
  });

  it('crédito sin saldo: todo es excedente y no hay abonos', () => {
    const r = repartirPago(plan(13), 500);
    expect(r.abonos).toHaveLength(0);
    expect(r.excedente).toBe(500);
  });

  it('la suma de los abonos más el excedente siempre es el monto', () => {
    for (const monto of [1, 199, 2237, 4474, 5000, 17896, 20000]) {
      const r = repartirPago(plan(5), monto);
      const total = r.abonos.reduce((s, a) => s + a.interes + a.capital, 0) + r.excedente;
      expect(total).toBe(monto);
    }
  });

  it('rechaza montos no positivos o no enteros', () => {
    expect(() => repartirPago(plan(5), 0)).toThrow();
    expect(() => repartirPago(plan(5), 10.5)).toThrow();
  });
});

describe('decidirCandado', () => {
  it('ACTIVAR hasta el fin del día de la primera cuota pendiente', () => {
    const r = repartirPago(plan(5), 4474); // cubre las 2 vencidas
    expect(decidirCandado(r)).toEqual({ accion: 'ACTIVAR', expiraEn: '2026-12-04 23:59:59' });
  });
});
