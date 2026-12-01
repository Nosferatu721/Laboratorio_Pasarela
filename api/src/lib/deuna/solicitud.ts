import { type Centavos, aNumero } from '../../domain/dinero';
import type { SolicitudPagoRequest } from './tipos';

export type FormatoDeuna = SolicitudPagoRequest['format'];
export type QrFormatDeuna = NonNullable<SolicitudPagoRequest['qrFormat']>;

/** Formatos que devuelven el código numérico de 6 dígitos. */
export const FORMATOS_CON_CODIGO: readonly FormatoDeuna[] = ['3', '4', '5'];
/** Formatos que devuelven QR / enlace (deeplink). */
export const FORMATOS_CON_QR: readonly FormatoDeuna[] = ['1', '2', '4', '5'];
export const FORMATOS_CON_ENLACE: readonly FormatoDeuna[] = ['0', '2', '5'];

/**
 * Comportamiento observado en el sandbox (2026-11-30), que la documentación no dice:
 * con format "3" o "4" y qrType "dynamic", expiredTime no puede pasar de 3 minutos
 * ("Expired time must not exceed 3 minutes when format is "3" or "4" …").
 */
export const MAX_MINUTOS_CON_CODIGO = 3;
const FORMATOS_LIMITADOS_A_3_MIN: readonly FormatoDeuna[] = ['3', '4'];

export interface OpcionesCobro {
  pointOfSale: string;
  format: FormatoDeuna;
  /** '' = no se envía (el sandbox rechaza qrFormat: "property qrFormat should not exist"). */
  qrFormat: QrFormatDeuna | '';
  expiredMin: number;
}

/** Arma el body de POST /payment/request para una orden (QR dinámico). */
export function armarSolicitudPago(
  opciones: OpcionesCobro,
  orden: { referencia: string; creditoId: number; monto: Centavos },
): SolicitudPagoRequest {
  const expiredTime = FORMATOS_LIMITADOS_A_3_MIN.includes(opciones.format)
    ? Math.min(opciones.expiredMin, MAX_MINUTOS_CON_CODIGO)
    : opciones.expiredMin;
  return {
    pointOfSale: opciones.pointOfSale,
    qrType: 'dynamic',
    amount: aNumero(orden.monto),
    detail: `Celya credito ${orden.creditoId}`.slice(0, 50),
    internalTransactionReference: orden.referencia,
    format: opciones.format,
    expiredTime,
    // Solo se incluye si está configurado. callbackUrl nunca se envía (el sandbox lo rechaza).
    ...(opciones.qrFormat ? { qrFormat: opciones.qrFormat } : {}),
  };
}
