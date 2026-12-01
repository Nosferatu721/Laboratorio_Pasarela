import { type Cuota, cuotasPendientes, pendienteCapital, pendienteInteres } from './cuotas';
import { type Centavos, esEntero } from './dinero';

export interface Abono {
  cuotaId: number;
  numero: number;
  interes: Centavos;
  capital: Centavos;
}

export interface ResultadoReparto {
  abonos: Abono[];
  /** Lo que sobra cuando ya no quedan cuotas: va a celuya.devolucion. */
  excedente: Centavos;
  /** Primera cuota que sigue pendiente después del pago (null = crédito pagado). */
  primeraPendiente: { numero: number; fechaPago: string } | null;
}

/**
 * Reparto simplificado del laboratorio: cuota por cuota, desde la más antigua,
 * primero el interés y luego el capital. Sin seguro, software, acuerdos ni
 * reprogramación (eso queda en lambda-recaudos).
 */
export function repartirPago(cuotas: readonly Cuota[], monto: Centavos): ResultadoReparto {
  esEntero(monto);
  if (monto <= 0) throw new Error(`El monto a repartir debe ser positivo (${monto})`);

  let restante = monto;
  const abonos: Abono[] = [];
  let primeraPendiente: ResultadoReparto['primeraPendiente'] = null;

  for (const cuota of cuotasPendientes(cuotas)) {
    const interes = Math.min(restante, pendienteInteres(cuota));
    restante -= interes;
    const capital = Math.min(restante, pendienteCapital(cuota));
    restante -= capital;

    if (interes + capital > 0) {
      abonos.push({ cuotaId: cuota.id, numero: cuota.numero, interes, capital });
    }
    const quedaPendiente = pendienteInteres(cuota) - interes + pendienteCapital(cuota) - capital > 0;
    if (quedaPendiente) {
      primeraPendiente = { numero: cuota.numero, fechaPago: cuota.fechaPago };
      break;
    }
  }

  return { abonos, excedente: restante, primeraPendiente };
}

export type DecisionCandado =
  | { accion: 'ACTIVAR'; expiraEn: string }
  | { accion: 'INACTIVAR'; expiraEn: null };

/**
 * ACTIVAR: el equipo queda habilitado hasta el final del día de la primera cuota
 * pendiente (si esa fecha ya pasó, sigue bloqueado). INACTIVAR: crédito pagado,
 * se libera el candado.
 */
export function decidirCandado(reparto: ResultadoReparto): DecisionCandado {
  return reparto.primeraPendiente
    ? { accion: 'ACTIVAR', expiraEn: `${reparto.primeraPendiente.fechaPago} 23:59:59` }
    : { accion: 'INACTIVAR', expiraEn: null };
}
