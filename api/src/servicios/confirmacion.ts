import { aCentavos, aDecimal } from '../domain/dinero';
import { desdeSqlEcuador, fechaDeunaASql } from '../domain/fechas';
import { decidirCandado, repartirPago } from '../domain/reparto';
import { ejecutar, enTransaccion, esDuplicado, obtenerPool } from '../lib/db';
import { type InfoPagoResponse, type WebhookPayload, clienteDeuna } from '../lib/deuna';
import { ESTADO_ACTIVO, ESTADO_PAGADO, cargarCredito, cargarCuotas } from './creditos';
import { type FilaOrden, cargarOrden } from './repositorio-ordenes';

/** Margen antes de dar por expirada una orden que DEUNA sigue reportando PENDING. */
const GRACIA_EXPIRACION_MS = 2 * 60_000;

export type Origen = 'WEBHOOK' | 'POLLING';

export type ResultadoConfirmacion =
  /** candado = null cuando todo el pago fue a devolución y el candado no se movió. */
  | { resultado: 'APLICADA'; abonos: number; excedente: number; candado: 'ACTIVAR' | 'INACTIVAR' | null }
  | { resultado: 'YA_APLICADA' | 'PENDIENTE' | 'EXPIRADA' | 'NO_EXISTE' | 'SIN_TRANSACCION' }
  | { resultado: 'RECHAZADA'; motivo: string };

/**
 * Único camino para aplicar un pago, venga del webhook o del polling.
 *
 * Nunca se confía en el webhook: se pregunta a DEUNA con /payment/info y solo
 * se aplica si responde APPROVED con el mismo monto, la misma referencia y el
 * mismo transactionId. Es idempotente: llamarla dos veces no aplica dos veces.
 */
export async function confirmarPago(
  ref: string,
  origen: Origen,
  webhook?: Pick<WebhookPayload, 'idTransaction'>,
): Promise<ResultadoConfirmacion> {
  const pool = obtenerPool();
  const orden = await cargarOrden(pool, ref);
  if (!orden) return { resultado: 'NO_EXISTE' };
  if (orden.estado === 'APLICADA') return { resultado: 'YA_APLICADA' };
  if (!orden.deuna_transaction_id) return { resultado: 'SIN_TRANSACCION' };

  if (webhook && webhook.idTransaction !== orden.deuna_transaction_id) {
    console.warn(`[confirmar] ${ref}: el webhook trae otro idTransaction`);
    return { resultado: 'RECHAZADA', motivo: 'TRANSACCION_NO_COINCIDE' };
  }

  // Puede lanzar ErrorDeuna: el llamador decide (webhook -> 503 para que DEUNA reintente).
  const info = await clienteDeuna().consultarPago(orden.deuna_transaction_id, ref);

  switch (info.status) {
    case 'APPROVED':
      break;
    case 'PENDING':
    case 'NOT_FOUND':
      return (await expirarSiVencio(orden)) ? { resultado: 'EXPIRADA' } : { resultado: 'PENDIENTE' };
    default:
      await marcarFallida(orden, `DEUNA reporta ${info.status}`);
      return { resultado: 'RECHAZADA', motivo: info.status };
  }

  const motivo = verificarAprobacion(orden, info);
  if (motivo) {
    // Dinero recibido que no cuadra: no se aplica y queda para revisión manual.
    console.error(`[confirmar] ${ref}: APPROVED que no cuadra -> ${motivo}`);
    await marcarFallida(orden, `REVISION_MANUAL: ${motivo}`);
    return { resultado: 'RECHAZADA', motivo };
  }

  return aplicarPago(ref, orden.credito_id, info, origen);
}

/** Devuelve el motivo si la respuesta APPROVED no corresponde a la orden. */
export function verificarAprobacion(orden: FilaOrden, info: InfoPagoResponse): string | null {
  if (info.transactionId !== orden.deuna_transaction_id) return 'TRANSACCION_NO_COINCIDE';
  if (info.internalTransactionReference !== orden.internal_ref) return 'REFERENCIA_NO_COINCIDE';
  if (info.currency && info.currency !== 'USD') return `MONEDA_${info.currency}`;
  let pagado: number;
  try {
    pagado = aCentavos(info.amount);
  } catch {
    return `MONTO_INVALIDO_${info.amount}`;
  }
  const esperado = aCentavos(orden.monto);
  if (pagado !== esperado) return `MONTO_NO_COINCIDE (esperado ${esperado}, pagado ${pagado} centavos)`;
  return null;
}

async function expirarSiVencio(orden: FilaOrden): Promise<boolean> {
  if (orden.estado !== 'PENDIENTE' || !orden.expira_en) return false;
  if (Date.now() < desdeSqlEcuador(orden.expira_en).getTime() + GRACIA_EXPIRACION_MS) return false;
  const r = await ejecutar(
    obtenerPool(),
    `UPDATE celuya.deuna_orden SET estado = 'EXPIRADA' WHERE id = ? AND estado = 'PENDIENTE'`,
    [orden.id],
  );
  return r.affectedRows === 1;
}

async function marcarFallida(orden: FilaOrden, detalle: string): Promise<void> {
  await ejecutar(
    obtenerPool(),
    `UPDATE celuya.deuna_orden SET estado = 'FALLIDA', detalle_error = ?
      WHERE id = ? AND estado <> 'APLICADA'`,
    [detalle.slice(0, 255), orden.id],
  );
}

/**
 * Aplica el pago en UNA transacción. Orden de bloqueo: crédito -> orden -> cuotas
 * (el mismo que crearOrden, para no provocar deadlocks).
 */
async function aplicarPago(
  ref: string,
  creditoId: number,
  info: InfoPagoResponse,
  origen: Origen,
): Promise<ResultadoConfirmacion> {
  return enTransaccion(async (conn) => {
    const credito = await cargarCredito(conn, creditoId, true);
    const orden = await cargarOrden(conn, ref, true);
    if (!credito || !orden) throw new Error(`Orden ${ref} o crédito ${creditoId} no existe`);
    if (orden.estado === 'APLICADA') return { resultado: 'YA_APLICADA' as const };

    // Idempotencia en la BD: UNIQUE(id_transaccion) y UNIQUE(orden_id).
    let notificacionId: number;
    try {
      const r = await ejecutar(
        conn,
        `INSERT INTO celuya.notificacionrecaudodv
           (id_transaccion, orden_id, credito_id, referencia_pago, transfer_number, valor, origen,
            pagador_identificacion, pagador_nombre, fecha_pago)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          info.transactionId,
          orden.id,
          credito.id,
          orden.internal_ref,
          info.transferNumber || null,
          orden.monto,
          origen,
          info.ordererIdentification || null,
          info.ordererName || null,
          fechaDeunaASql(info.date),
        ],
      );
      notificacionId = r.insertId;
    } catch (error) {
      if (esDuplicado(error)) return { resultado: 'YA_APLICADA' as const };
      throw error;
    }

    const monto = aCentavos(orden.monto);
    const reparto = repartirPago(await cargarCuotas(conn, credito.id, true), monto);

    for (const abono of reparto.abonos) {
      await ejecutar(
        conn,
        `UPDATE celya.pago_programado
            SET pago_acumulado_interes = pago_acumulado_interes + ?,
                pago_acumulado_capital = pago_acumulado_capital + ?
          WHERE id = ?`,
        [aDecimal(abono.interes), aDecimal(abono.capital), abono.cuotaId],
      );
      await ejecutar(
        conn,
        `INSERT INTO celya.pago_realizado
           (credito_id, pago_programado_id, canal, numero_recibo, valor, intereses, capital, fecha_pago)
         VALUES (?, ?, 'DEUNA', ?, ?, ?, ?, NOW())`,
        [
          credito.id,
          abono.cuotaId,
          orden.internal_ref,
          aDecimal(abono.interes + abono.capital),
          aDecimal(abono.interes),
          aDecimal(abono.capital),
        ],
      );
    }

    if (reparto.excedente > 0) {
      await ejecutar(
        conn,
        `INSERT INTO celuya.devolucion (credito_id, notificacion_id, referencia, valor, motivo)
         VALUES (?, ?, ?, ?, ?)`,
        [
          credito.id,
          notificacionId,
          orden.internal_ref,
          aDecimal(reparto.excedente),
          reparto.abonos.length ? 'EXCEDENTE: el pago supera el saldo del crédito' : 'SIN_CUOTAS: el crédito ya no tenía saldo',
        ],
      );
    }

    // El candado solo se mueve si el pago abonó algo (no si todo fue devolución).
    const candado = decidirCandado(reparto);
    if (reparto.abonos.length) {
      if (candado.accion === 'INACTIVAR' && credito.estadoId === ESTADO_ACTIVO) {
        await ejecutar(
          conn,
          `UPDATE celya.credito SET estado_id = ?, fecha_cierre = NOW() WHERE id = ?`,
          [ESTADO_PAGADO, credito.id],
        );
      }
      await ejecutar(
        conn,
        `INSERT INTO celuya.candado_log (credito_id, tag, accion, expira_en, orden_id) VALUES (?, ?, ?, ?, ?)`,
        [credito.id, credito.tag, candado.accion, candado.expiraEn, orden.id],
      );
    }

    await ejecutar(
      conn,
      `UPDATE celuya.deuna_orden
          SET estado = 'APLICADA', aplicada_en = NOW(), transfer_number = ?, detalle_error = NULL
        WHERE id = ?`,
      [info.transferNumber || null, orden.id],
    );

    return {
      resultado: 'APLICADA' as const,
      abonos: reparto.abonos.length,
      excedente: reparto.excedente,
      candado: reparto.abonos.length ? candado.accion : null,
    };
  });
}
