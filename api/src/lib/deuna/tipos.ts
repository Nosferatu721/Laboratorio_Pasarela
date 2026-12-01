/**
 * Tipos de la API de DEUNA (lambda-recaudos/docs/deuna/deuna_api_spec.md).
 * Los nombres respetan los del API, incluidas sus inconsistencias (§6).
 */

/** POST <DEUNA_API_URL>/payment/request (sandbox: /sandbox/v1, producción: /merchant/v1) */
export interface SolicitudPagoRequest {
  pointOfSale: string;
  qrType: 'static' | 'dynamic';
  /** USD, decimal con punto, >= 0.01. */
  amount: number;
  /** Interno, <= 50 caracteres. */
  detail: string;
  /** Hasta 36 caracteres (documentación del portal; el spec viejo decía < 20). */
  internalTransactionReference: string;
  /** "3", "4" y "5" exigen qrType "dynamic". */
  format: '0' | '1' | '2' | '3' | '4' | '5';
  /** Minutos: static 1–30, dynamic 1–720. */
  expiredTime?: number;
  qrFormat?: 'pngQr300x300_bw_onlyPOS' | 'svgQr300x300_color' | 'svgQr300x300_bw';
  callbackUrl?: string;
}

export interface SolicitudPagoResponse {
  /** UUID de DEUNA: se guarda para consultas y devoluciones. */
  transactionId: string;
  /** "1" = solicitud exitosa (aquí status es un texto con un número). */
  status: string;
  deeplink?: string;
  qr?: string;
  numericCode?: string;
}

/** POST <DEUNA_API_URL>/payment/info */
export interface InfoPagoRequest {
  /** Sic: "Transacion" sin la segunda "c". */
  idTransacionReference: string;
  /** "0" = transactionId, "1" = internalTransactionReference, "2" = transferNumber. */
  idType: '0' | '1' | '2';
}

export type EstadoInfo = 'APPROVED' | 'PENDING' | 'REVERSED' | 'REVERSED_FAILED' | 'NOT_FOUND';

export interface InfoPagoResponse {
  status: EstadoInfo;
  internalTransactionReference: string;
  /**
   * 0 mientras está PENDING. La documentación dice number, pero el sandbox lo envía
   * como texto ("2") en /payment/info (observado el 2026-11-30); en el webhook llega como número.
   */
  amount: number | string;
  /** Aquí se llama transactionId; en el webhook, idTransaction. */
  transactionId: string;
  transferNumber: string;
  /** '9/30/2025, 12:57:55 PM' */
  date: string;
  branchId: string;
  posId: string;
  currency: string;
  description: string;
  /** En el webhook: customerFullName. */
  ordererName: string;
  /** En el webhook: customerIdentification. */
  ordererIdentification: string;
}

/** POST <DEUNA_API_URL>/payment/refund */
export interface DevolucionRequest {
  idTransacionReference: string;
  /** Ojo: aquí "1" = transferNumber (en /info, "1" es internalTransactionReference). */
  idType: '0' | '1';
}

export interface DevolucionResponse {
  /** Aquí status es booleano. */
  status: boolean;
  message: string;
  transactionReverseId: string;
}

/** Lo que DEUNA envía al webhook. status es "SUCCESS" (otro formato más). */
export interface WebhookPayload {
  status: string;
  amount: number;
  idTransaction: string;
  internalTransactionReference: string;
  transferNumber?: string;
  date?: string;
  branchId?: string;
  posId?: string;
  currency?: string;
  description?: string;
  customerIdentification?: string;
  customerFullName?: string;
}

export interface ClienteDeuna {
  solicitarPago(req: SolicitudPagoRequest): Promise<SolicitudPagoResponse>;
  /** Consulta por transactionId (idType "0"). */
  consultarPago(transactionId: string, referencia: string): Promise<InfoPagoResponse>;
}

/** Error al hablar con DEUNA. `transitorio` = vale la pena reintentar (red, timeout, 5xx). */
export class ErrorDeuna extends Error {
  constructor(
    mensaje: string,
    readonly transitorio: boolean,
    readonly httpStatus?: number,
    readonly cuerpo?: unknown,
  ) {
    super(mensaje);
  }
}
