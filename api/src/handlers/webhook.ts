import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config';
import { ErrorDeuna } from '../lib/deuna';
import { HttpError, json, leerJson, manejar, validar } from '../lib/http';
import { confirmarPago } from '../servicios/confirmacion';

// Solo se exige lo que se usa; el resto del payload se guarda tal cual en la bitácora.
// amount no se usa (el monto se verifica con /payment/info), así que no se exige su tipo.
const cuerpo = z.looseObject({
  status: z.string(),
  idTransaction: z.string().min(1).max(36),
  internalTransactionReference: z.string().min(1).max(36),
});

function tokenValido(recibido: string | undefined, esperado: string): boolean {
  if (!esperado || !recibido) return false;
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /webhook/deuna
 * DEUNA avisa que un pago fue exitoso. El aviso no se cree a ciegas:
 * confirmarPago() verifica con /payment/info antes de aplicar.
 *  - 401 si el header personalizado no coincide (sin token configurado, se rechaza todo).
 *  - 503 si DEUNA no responde al verificar: DEUNA reintenta 3 veces cada 30 s.
 *  - 200 en el resto de casos, incluso si no se aplica (reintentar no cambiaría nada).
 */
export const handler = manejar(
  'webhookDeuna',
  async (event, ctx) => {
    const cfg = config();
    // API Gateway (HTTP API) entrega los headers en minúsculas.
    if (!tokenValido(event.headers[cfg.WEBHOOK_HEADER.toLowerCase()], cfg.WEBHOOK_TOKEN)) {
      throw new HttpError(401, 'NO_AUTORIZADO', 'Header de autenticación inválido.');
    }
    const payload = validar(cuerpo, leerJson(event));
    ctx.referencia = payload.internalTransactionReference;

    if (payload.status !== 'SUCCESS') {
      return json(200, { recibido: true, resultado: 'IGNORADO', motivo: `status ${payload.status}` });
    }
    try {
      const r = await confirmarPago(payload.internalTransactionReference, 'WEBHOOK', payload);
      return json(200, { recibido: true, ...r });
    } catch (error) {
      if (error instanceof ErrorDeuna && error.transitorio) {
        return json(503, { recibido: false, resultado: 'REINTENTAR', motivo: error.message });
      }
      throw error;
    }
  },
  { bitacora: true },
);
