import { config } from '../../config';
import { registrar } from '../bitacora';
import {
  type ClienteDeuna,
  ErrorDeuna,
  type InfoPagoRequest,
  type InfoPagoResponse,
  type SolicitudPagoRequest,
  type SolicitudPagoResponse,
} from './tipos';

/**
 * Cliente real de DEUNA con fetch nativo y timeout.
 * Rutas según la documentación del portal de negocios:
 *   sandbox:    https://apis-merchant.pdn.deunalab.com/sandbox/v1/payment/{request,info}
 *   producción: https://apis-merchant.pdn.deunalab.com/merchant/v1/payment/{request,info}
 */
export class ClienteDeunaHttp implements ClienteDeuna {
  async solicitarPago(req: SolicitudPagoRequest): Promise<SolicitudPagoResponse> {
    const r = await this.post<SolicitudPagoResponse>('/payment/request', req, req.internalTransactionReference);
    if (String(r?.status) !== '1' || !r.transactionId) {
      throw new ErrorDeuna(`DEUNA no creó el cobro (status ${r?.status})`, false, 200, r);
    }
    return {
      ...r,
      numericCode: normalizarCodigo(r.numericCode),
      qr: normalizarQr(r.qr),
    };
  }

  async consultarPago(transactionId: string, referencia: string): Promise<InfoPagoResponse> {
    const body: InfoPagoRequest = { idTransacionReference: transactionId, idType: '0' };
    return this.post<InfoPagoResponse>('/payment/info', body, referencia);
  }

  private async post<T>(ruta: string, body: unknown, referencia: string): Promise<T> {
    const cfg = config();
    const url = `${cfg.DEUNA_API_URL.replace(/\/+$/, '')}${ruta}`;
    const inicio = Date.now();
    let status: number | null = null;
    let respuesta: unknown;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.DEUNA_API_KEY,
          'x-api-secret': cfg.DEUNA_API_SECRET,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(cfg.DEUNA_TIMEOUT_MS),
      });
      status = res.status;
      const texto = await res.text();
      try {
        respuesta = texto ? JSON.parse(texto) : null;
      } catch {
        respuesta = { textoNoJson: texto.slice(0, 500) };
      }
      if (!res.ok) {
        const detalle = mensajeErrorDeuna(respuesta);
        throw new ErrorDeuna(
          `DEUNA respondió ${res.status} en ${ruta}${detalle ? `: ${detalle}` : ''}`,
          res.status >= 500 || res.status === 429,
          res.status,
          respuesta,
        );
      }
      return respuesta as T;
    } catch (error) {
      if (error instanceof ErrorDeuna) throw error;
      // Red caída, DNS, timeout (AbortSignal): transitorio.
      respuesta = { error: (error as Error).name, mensaje: (error as Error).message };
      throw new ErrorDeuna(`No se pudo contactar a DEUNA (${(error as Error).name})`, true);
    } finally {
      await registrar({
        direccion: 'SALIDA',
        endpoint: `POST ${new URL(url).pathname}`,
        referencia,
        httpStatus: status,
        request: body,
        response: respuesta,
        duracionMs: Date.now() - inicio,
      });
    }
  }
}

/**
 * Los errores de DEUNA traen el motivo anidado en formas distintas, p. ej.:
 *   { message: { response: { message: ["When format is …"] } } }
 *   { message: { response: { errors: [{ reason: "Invalid point of sale number" }] } } }
 *   { message: "The transfer number … is invalid", error: { … } }
 *   { error: { response: { cancelError: "…", reverseError: "…" } } }
 * Devuelve el texto más útil que encuentre (o null).
 */
export function mensajeErrorDeuna(cuerpo: unknown): string | null {
  const textos: string[] = [];
  const visitar = (v: unknown, clave: string, profundidad: number): void => {
    if (profundidad > 6 || v === null || v === undefined) return;
    if (typeof v === 'string') {
      const generico = /^(Bad Request( Exception)?|Http Exception|HttpException|BadRequestException|Not Found)$/i;
      if (['message', 'reason', 'cancelError', 'reverseError', 'error', 'details'].includes(clave) && !generico.test(v)) {
        textos.push(v);
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) visitar(x, clave, profundidad + 1);
      return;
    }
    if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) visitar(x, k, profundidad + 1);
    }
  };
  visitar(cuerpo, '', 0);
  const unicos = [...new Set(textos)];
  return unicos.length ? unicos.join(' | ').slice(0, 240) : null;
}

/** La documentación tipa numericCode como "numeric": si llega como número, se pierden los ceros a la izquierda. */
export function normalizarCodigo(codigo: unknown): string | undefined {
  if (codigo === undefined || codigo === null || codigo === '') return undefined;
  return String(codigo).padStart(6, '0');
}

/**
 * El QR es "img base64". Se normaliza a data URI para que el portal lo use en <img src>:
 * data URI tal cual; SVG en texto plano; o base64 suelto (SVG o PNG según su contenido).
 */
export function normalizarQr(qr: unknown): string | undefined {
  if (typeof qr !== 'string' || !qr) return undefined;
  const limpio = qr.trim();
  if (limpio.startsWith('data:')) return limpio;
  if (limpio.startsWith('<')) return `data:image/svg+xml;base64,${Buffer.from(limpio).toString('base64')}`;
  const inicio = Buffer.from(limpio.slice(0, 64), 'base64').toString('latin1');
  const tipo = /<svg|<\?xml/.test(inicio) ? 'image/svg+xml' : 'image/png';
  return `data:${tipo};base64,${limpio}`;
}
