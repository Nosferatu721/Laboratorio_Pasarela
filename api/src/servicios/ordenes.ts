import { config } from '../config';
import { type Centavos, aCentavos, aDecimal } from '../domain/dinero';
import { desdeSqlEcuador, hoyEcuador, isoEcuador, sqlAIso } from '../domain/fechas';
import { crearReferencia } from '../domain/referencia';
import { calcularResumen, validarMonto } from '../domain/resumen';
import { ejecutar, enTransaccion, fila, obtenerPool } from '../lib/db';
import { ErrorDeuna, clienteDeuna } from '../lib/deuna';
import { armarSolicitudPago } from '../lib/deuna/solicitud';
import { HttpError } from '../lib/http';
import { buscarCreditoActivo, cargarCuotas } from './creditos';
import { confirmarPago } from './confirmacion';
import { type EstadoOrden, type FilaOrden, cargarOrden } from './repositorio-ordenes';

export type { EstadoOrden, FilaOrden };

/**
 * Crea la orden y pide el cobro a DEUNA.
 * 1. En una transacción: bloquea el crédito, recalcula el saldo, valida el monto,
 *    anula la orden viva anterior e inserta la nueva (CREADA).
 * 2. Fuera de la transacción (no se bloquea la BD mientras se espera a DEUNA):
 *    POST /payment/request. Si responde, la orden pasa a PENDIENTE; si no, a FALLIDA.
 */
export async function crearOrden(datos: { cedula: string; monto: Centavos }): Promise<FilaOrden> {
  const cfg = config();

  const { ordenId, ref, creditoId } = await enTransaccion(async (conn) => {
    const credito = await buscarCreditoActivo(conn, datos.cedula, true);
    if (!credito) {
      throw new HttpError(404, 'CREDITO_NO_ENCONTRADO', 'No encontramos un crédito activo con esa cédula.');
    }
    const resumen = calcularResumen(await cargarCuotas(conn, credito.id), hoyEcuador());
    const error = validarMonto(datos.monto, resumen.rango);
    if (error) throw new HttpError(422, 'MONTO_FUERA_DE_RANGO', error, { rango: resumen.rango });

    // Solo una orden viva por crédito (uq_orden_viva). Si el cliente ya estaba
    // pagando la anterior y DEUNA la aprueba, se aplica igual: el dinero es real.
    await ejecutar(
      conn,
      `UPDATE celuya.deuna_orden SET estado = 'ANULADA'
        WHERE credito_id = ? AND estado IN ('CREADA', 'PENDIENTE')`,
      [credito.id],
    );
    const sig = await fila<{ siguiente: number }>(
      conn,
      `SELECT COALESCE(MAX(consecutivo), 0) + 1 AS siguiente FROM celuya.deuna_orden WHERE credito_id = ?`,
      [credito.id],
    );
    const ref = crearReferencia(credito.id, sig!.siguiente);
    const res = await ejecutar(
      conn,
      `INSERT INTO celuya.deuna_orden (internal_ref, credito_id, consecutivo, monto, estado)
       VALUES (?, ?, ?, ?, 'CREADA')`,
      [ref, credito.id, sig!.siguiente, aDecimal(datos.monto)],
    );
    return { ordenId: res.insertId, ref, creditoId: credito.id };
  });

  try {
    const solicitud = armarSolicitudPago(
      {
        pointOfSale: cfg.DEUNA_POS || 'MOCK',
        format: cfg.DEUNA_FORMAT,
        qrFormat: cfg.DEUNA_QR_FORMAT,
        expiredMin: cfg.DEUNA_EXPIRED_MIN,
      },
      { referencia: ref, creditoId, monto: datos.monto },
    );
    const cobro = await clienteDeuna().solicitarPago(solicitud);
    await ejecutar(
      obtenerPool(),
      `UPDATE celuya.deuna_orden
          SET estado = 'PENDIENTE', deuna_transaction_id = ?, numeric_code = ?, deeplink = ?, qr = ?,
              expira_en = NOW() + INTERVAL ? MINUTE
        WHERE id = ? AND estado = 'CREADA'`,
      [cobro.transactionId, cobro.numericCode ?? null, cobro.deeplink ?? null, cobro.qr ?? null, solicitud.expiredTime, ordenId],
    );
  } catch (error) {
    const mensaje = error instanceof ErrorDeuna ? error.message : (error as Error).message;
    await ejecutar(
      obtenerPool(),
      `UPDATE celuya.deuna_orden SET estado = 'FALLIDA', detalle_error = ? WHERE id = ?`,
      [mensaje.slice(0, 255), ordenId],
    );
    console.error(`[crearOrden] ${ref}:`, mensaje);
    // En el laboratorio se devuelve el motivo de DEUNA para depurar (p. ej. "Invalid point of sale number").
    throw new HttpError(502, 'DEUNA_NO_DISPONIBLE', 'No pudimos generar el cobro con DEUNA. Intenta de nuevo en unos minutos.', {
      referencia: ref,
      deuna: mensaje,
    });
  }

  return (await cargarOrden(obtenerPool(), ref))!;
}

/**
 * Pausa mínima entre dos verificaciones manuales de la misma orden (igual a la espera
 * del botón en el portal). Cuenta desde la última consulta a /payment/info, sea de
 * «verificar» o del polling: comparten ultima_consulta_en.
 */
const VERIFICAR_CADA_S = 30;

/**
 * Toma el turno para consultar /payment/info. El UPDATE condicional hace de
 * candado: solo una petición gana la consulta en cada ventana de tiempo.
 */
async function tomarTurno(ordenId: number, despuesDeS: number, cadaS: number): Promise<boolean> {
  const turno = await ejecutar(
    obtenerPool(),
    `UPDATE celuya.deuna_orden SET ultima_consulta_en = NOW()
      WHERE id = ? AND estado = 'PENDIENTE'
        AND creado_en <= NOW() - INTERVAL ? SECOND
        AND (ultima_consulta_en IS NULL OR ultima_consulta_en <= NOW() - INTERVAL ? SECOND)`,
    [ordenId, despuesDeS, cadaS],
  );
  return turno.affectedRows === 1;
}

/**
 * Polling del portal. Si la orden sigue PENDIENTE, tiene al menos POLL_DESPUES_S
 * segundos y nadie consultó a DEUNA en los últimos POLL_CADA_S, consulta
 * /payment/info (respaldo por si el webhook no llega).
 */
export async function obtenerOrdenConPolling(ref: string): Promise<FilaOrden | undefined> {
  const cfg = config();
  const pool = obtenerPool();
  const orden = await cargarOrden(pool, ref);
  if (!orden || orden.estado !== 'PENDIENTE') return orden;

  if (await tomarTurno(orden.id, cfg.POLL_DESPUES_S, cfg.POLL_CADA_S)) {
    try {
      await confirmarPago(ref, 'POLLING');
    } catch (error) {
      // El polling no falla por DEUNA: el portal sigue esperando y reintenta.
      console.error(`[polling] ${ref}:`, (error as Error).message);
    }
    return cargarOrden(pool, ref);
  }
  return orden;
}

export type ResultadoVerificacion =
  | Awaited<ReturnType<typeof confirmarPago>>
  | { resultado: 'ESPERA'; motivo: string }
  | { resultado: 'ERROR_DEUNA'; motivo: string };

/**
 * «Ya pagué, verificar»: consulta /payment/info de inmediato (sin esperar el
 * polling), con una pausa mínima de VERIFICAR_CADA_S entre intentos.
 * Devuelve también el resultado de la verificación, útil para depurar.
 */
export async function verificarOrden(
  ref: string,
): Promise<{ orden: FilaOrden; verificacion: ResultadoVerificacion } | undefined> {
  const pool = obtenerPool();
  const orden = await cargarOrden(pool, ref);
  if (!orden) return undefined;
  if (orden.estado !== 'PENDIENTE') {
    return { orden, verificacion: { resultado: 'ESPERA', motivo: `La orden está ${orden.estado}` } };
  }
  if (!(await tomarTurno(orden.id, 0, VERIFICAR_CADA_S))) {
    return { orden, verificacion: { resultado: 'ESPERA', motivo: `Espera ${VERIFICAR_CADA_S} s entre verificaciones` } };
  }
  let verificacion: ResultadoVerificacion;
  try {
    verificacion = await confirmarPago(ref, 'POLLING');
  } catch (error) {
    verificacion = { resultado: 'ERROR_DEUNA', motivo: (error as Error).message };
  }
  return { orden: (await cargarOrden(pool, ref))!, verificacion };
}

export interface VistaOrden {
  referencia: string;
  estado: EstadoOrden;
  monto: Centavos;
  expiraEn: string | null;
  numericCode: string | null;
  /** El código de 6 dígitos dura 3 minutos fijos (documentación de DEUNA), aunque el QR dure más. */
  codigoExpiraEn: string | null;
  deeplink: string | null;
  qr: string | null;
  aplicadaEn: string | null;
  /** Solo cuando la orden quedó APLICADA. */
  candado: { accion: 'ACTIVAR' | 'INACTIVAR'; expiraEn: string | null } | null;
  creditoPagado: boolean;
  /** Solo para pruebas del laboratorio (Bruno, webhook simulado). En producción no se expondría. */
  deunaTransactionId: string | null;
  /** transferNumber de DEUNA del pago aplicado (celuya.notificacionrecaudodv); null si no está APLICADA. */
  numeroTransferencia: string | null;
  detalleError: string | null;
}

const VIGENCIA_CODIGO_MS = 3 * 60_000;

/** Lo que ve el portal de una orden. */
export async function vistaOrden(orden: FilaOrden): Promise<VistaOrden> {
  const aplicada = orden.estado === 'APLICADA';
  const [candado, pago] = aplicada
    ? await Promise.all([
        fila<{ accion: 'ACTIVAR' | 'INACTIVAR'; expira_en: string | null }>(
          obtenerPool(),
          `SELECT accion, expira_en FROM celuya.candado_log WHERE orden_id = ? ORDER BY id DESC LIMIT 1`,
          [orden.id],
        ),
        fila<{ transfer_number: string | null }>(
          obtenerPool(),
          `SELECT transfer_number FROM celuya.notificacionrecaudodv WHERE orden_id = ? ORDER BY id DESC LIMIT 1`,
          [orden.id],
        ),
      ])
    : [undefined, undefined];
  const vigente = orden.estado === 'PENDIENTE';
  return {
    referencia: orden.internal_ref,
    estado: orden.estado,
    monto: aCentavos(orden.monto),
    expiraEn: sqlAIso(orden.expira_en),
    numericCode: vigente ? orden.numeric_code : null,
    codigoExpiraEn: vigente && orden.numeric_code ? vencimientoCodigo(orden) : null,
    deeplink: vigente ? orden.deeplink : null,
    qr: vigente ? orden.qr : null,
    aplicadaEn: sqlAIso(orden.aplicada_en),
    candado: candado ? { accion: candado.accion, expiraEn: sqlAIso(candado.expira_en) } : null,
    creditoPagado: candado?.accion === 'INACTIVAR',
    deunaTransactionId: orden.deuna_transaction_id,
    numeroTransferencia: pago?.transfer_number || null,
    detalleError: orden.detalle_error,
  };
}

/** El primero entre la expiración del QR y creado_en + 3 minutos. */
function vencimientoCodigo(orden: FilaOrden): string | null {
  const codigo = desdeSqlEcuador(orden.creado_en).getTime() + VIGENCIA_CODIGO_MS;
  const qr = orden.expira_en ? desdeSqlEcuador(orden.expira_en).getTime() : Number.POSITIVE_INFINITY;
  return isoEcuador(new Date(Math.min(codigo, qr)));
}
