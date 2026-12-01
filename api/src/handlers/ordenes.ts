import { z } from 'zod';
import { esReferencia } from '../domain/referencia';
import { HttpError, json, leerJson, manejar, validar } from '../lib/http';
import { crearOrden, obtenerOrdenConPolling, verificarOrden, vistaOrden } from '../servicios/ordenes';
import { cedula, centavos, serial } from './esquemas';

const cuerpo = z.object({ cedula, serial, monto: centavos });

/**
 * POST /ordenes { cedula, serial, monto }
 * Se vuelve a identificar al cliente (no se confía en un creditoId enviado por el
 * navegador). Crea la orden y el cobro DEUNA; responde con QR, código y enlace.
 */
export const crear = manejar(
  'crearOrden',
  async (event, ctx) => {
    const datos = validar(cuerpo, leerJson(event));
    ctx.referencia = datos.cedula;
    const orden = await crearOrden(datos);
    ctx.referencia = orden.internal_ref;
    return json(201, await vistaOrden(orden));
  },
  { bitacora: true },
);

/**
 * GET /ordenes/{ref}
 * Estado de la orden para el polling del portal (sin bitácora: se llama cada pocos segundos).
 */
export const ver = manejar('verOrden', async (event) => {
  const ref = event.pathParameters?.ref ?? '';
  if (!esReferencia(ref)) throw new HttpError(400, 'REFERENCIA_INVALIDA', 'La referencia no tiene el formato esperado.');
  const orden = await obtenerOrdenConPolling(ref);
  if (!orden) throw new HttpError(404, 'ORDEN_NO_ENCONTRADA', 'No existe una orden con esa referencia.');
  return json(200, await vistaOrden(orden));
});

/**
 * POST /ordenes/{ref}/verificar
 * «Ya pagué»: consulta /payment/info de inmediato. Responde la orden y el resultado
 * de la verificación (APLICADA, PENDIENTE, RECHAZADA, ERROR_DEUNA…).
 */
export const verificar = manejar(
  'verificarOrden',
  async (event, ctx) => {
    const ref = event.pathParameters?.ref ?? '';
    if (!esReferencia(ref)) throw new HttpError(400, 'REFERENCIA_INVALIDA', 'La referencia no tiene el formato esperado.');
    ctx.referencia = ref;
    const r = await verificarOrden(ref);
    if (!r) throw new HttpError(404, 'ORDEN_NO_ENCONTRADA', 'No existe una orden con esa referencia.');
    return json(200, { ...(await vistaOrden(r.orden)), verificacion: r.verificacion });
  },
  { bitacora: true },
);
