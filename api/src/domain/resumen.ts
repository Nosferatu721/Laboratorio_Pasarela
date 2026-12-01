import { type Cuota, cuotasPendientes, pendienteDe, sumar } from './cuotas';
import type { Centavos } from './dinero';

/** Mínimo general del portal: $2,00. */
export const MINIMO_GENERAL: Centavos = 200;
/** Mínimo que acepta DEUNA (`amount >= 0.01`). Se usa cuando el saldo es menor a $2,00. */
export const MINIMO_DEUNA: Centavos = 1;

export interface Rango {
  minimo: Centavos;
  maximo: Centavos;
}

export interface Resumen {
  /** Saldo de las cuotas con fecha de pago <= hoy. */
  vencido: Centavos;
  cuotasVencidas: number;
  /** Primera cuota pendiente con fecha futura. */
  proximaCuota: { numero: number; fecha: string; valor: Centavos } | null;
  saldoTotal: Centavos;
  cuotasPendientes: number;
  /** null cuando no hay nada que pagar. */
  rango: Rango | null;
}

/** Resumen de deuda que ve el cliente. `hoy` es 'YYYY-MM-DD' en hora de Ecuador. */
export function calcularResumen(cuotas: readonly Cuota[], hoy: string): Resumen {
  const pendientes = cuotasPendientes(cuotas);
  const vencidas = pendientes.filter((c) => c.fechaPago <= hoy);
  const proxima = pendientes.find((c) => c.fechaPago > hoy);
  const saldoTotal = sumar(pendientes.map(pendienteDe));
  return {
    vencido: sumar(vencidas.map(pendienteDe)),
    cuotasVencidas: vencidas.length,
    proximaCuota: proxima
      ? { numero: proxima.numero, fecha: proxima.fechaPago, valor: pendienteDe(proxima) }
      : null,
    saldoTotal,
    cuotasPendientes: pendientes.length,
    rango: calcularRango(saldoTotal),
  };
}

/** Mínimo $2,00 y máximo el saldo; si el saldo es menor a $2,00, desde $0,01 hasta el saldo. */
export function calcularRango(saldoTotal: Centavos): Rango | null {
  if (saldoTotal <= 0) return null;
  return {
    minimo: saldoTotal < MINIMO_GENERAL ? MINIMO_DEUNA : MINIMO_GENERAL,
    maximo: saldoTotal,
  };
}

/** Devuelve el motivo del rechazo, o null si el monto es válido. */
export function validarMonto(monto: Centavos, rango: Rango | null): string | null {
  if (!Number.isSafeInteger(monto)) return 'El monto debe ser un número entero de centavos.';
  if (!rango) return 'El crédito no tiene saldo pendiente.';
  if (monto < rango.minimo) return `El monto mínimo es ${rango.minimo} centavos.`;
  if (monto > rango.maximo) return `El monto máximo es el saldo total (${rango.maximo} centavos).`;
  return null;
}
