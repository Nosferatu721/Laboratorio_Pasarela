import type { Cuota } from '../src/domain/cuotas';

/** Plan del boceto: 13 cuotas de $22,37 cada 14 días; interés 2,80 → 0,40. */
export function plan(pagadas: number, inicio = '2026-08-28'): Cuota[] {
  return Array.from({ length: 13 }, (_, i) => {
    const fecha = new Date(`${inicio}T00:00:00Z`);
    fecha.setUTCDate(fecha.getUTCDate() + 14 * i);
    const interes = 280 - 20 * i;
    const capital = 2237 - interes;
    const pagada = i < pagadas;
    return {
      id: 100 + i + 1,
      numero: i + 1,
      fechaPago: fecha.toISOString().slice(0, 10),
      valor: 2237,
      interes,
      capital,
      abonadoInteres: pagada ? interes : 0,
      abonadoCapital: pagada ? capital : 0,
    };
  });
}
