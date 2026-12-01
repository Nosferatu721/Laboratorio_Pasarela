import { z } from 'zod';
import { config } from '../config';
import { aNumero } from '../domain/dinero';
import { esReferencia } from '../domain/referencia';
import { obtenerPool } from '../lib/db';
import { pagarMock } from '../lib/deuna/mock';
import { HttpError, json, leerJson, manejar, validar } from '../lib/http';
import { cargarOrden } from '../servicios/repositorio-ordenes';
import { centavos } from './esquemas';

const cuerpo = z.object({
  referencia: z.string().refine(esReferencia, 'Referencia inválida.'),
  /** Para probar un pago que no cuadra con la orden. */
  monto: centavos.optional(),
  /** REVERSED, etc. Por defecto APPROVED. */
  estado: z.enum(['APPROVED', 'REVERSED', 'REVERSED_FAILED']).optional(),
  /** true = solo arma el payload del webhook, sin marcar la transacción como pagada. */
  soloPayload: z.boolean().optional(),
});

/**
 * POST /mock/deuna/pagar (solo con DEUNA_MODE=mock)
 * Hace lo que en la vida real hace el cliente en la app DEUNA: paga.
 * Devuelve el payload del webhook que DEUNA enviaría; scripts/simular-webhook.ts lo envía.
 */
export const pagar = manejar('mockPagar', async (event) => {
  if (config().DEUNA_MODE !== 'mock') throw new HttpError(404, 'NO_DISPONIBLE', 'Solo existe con DEUNA_MODE=mock.');
  const datos = validar(cuerpo, leerJson(event));
  const orden = await cargarOrden(obtenerPool(), datos.referencia);
  if (!orden) throw new HttpError(404, 'ORDEN_NO_ENCONTRADA', 'No existe una orden con esa referencia.');
  if (!orden.deuna_transaction_id) throw new HttpError(409, 'SIN_TRANSACCION', 'La orden no tiene cobro en DEUNA.');
  const webhook = pagarMock(orden.deuna_transaction_id, {
    amount: datos.monto === undefined ? undefined : aNumero(datos.monto),
    status: datos.estado,
    soloPayload: datos.soloPayload,
  });
  return json(200, { webhook });
});
