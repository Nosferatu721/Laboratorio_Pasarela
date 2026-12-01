import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { registrar } from '../bitacora';
import { FORMATOS_CON_CODIGO, FORMATOS_CON_ENLACE, FORMATOS_CON_QR, MAX_MINUTOS_CON_CODIGO } from './solicitud';
import {
  type ClienteDeuna,
  ErrorDeuna,
  type EstadoInfo,
  type InfoPagoResponse,
  type SolicitudPagoRequest,
  type SolicitudPagoResponse,
  type WebhookPayload,
} from './tipos';

/**
 * DEUNA simulado (DEUNA_MODE=mock). Responde con la misma forma que el API real.
 *
 * serverless-offline corre cada función en su propio worker thread, así que el
 * estado no puede vivir en memoria: se guarda en un JSON en el directorio
 * temporal. Cada transacción empieza PENDING; POST /mock/deuna/pagar la
 * aprueba (lo que en la vida real hace el cliente en la app DEUNA).
 */
interface TransaccionMock {
  transactionId: string;
  internalTransactionReference: string;
  amount: number;
  status: EstadoInfo;
  transferNumber: string;
  date: string;
  description: string;
}

const ARCHIVO = process.env.MOCK_DEUNA_STORE ?? join(tmpdir(), 'pasarela-deone-mock-deuna.json');

function leer(): Record<string, TransaccionMock> {
  try {
    return JSON.parse(readFileSync(ARCHIVO, 'utf8')) as Record<string, TransaccionMock>;
  } catch {
    return {};
  }
}

function guardar(datos: Record<string, TransaccionMock>): void {
  const temporal = `${ARCHIVO}.${process.pid}.${randomInt(1e9)}`;
  writeFileSync(temporal, JSON.stringify(datos, null, 2));
  renameSync(temporal, ARCHIVO); // atómico: nadie lee un archivo a medio escribir
}

/** Fecha en el formato de DEUNA: '9/30/2025, 12:57:55 PM' (hora de Ecuador). */
function fechaDeuna(d = new Date()): string {
  return d.toLocaleString('en-US', { timeZone: 'America/Guayaquil' });
}

export class ClienteDeunaMock implements ClienteDeuna {
  async solicitarPago(req: SolicitudPagoRequest): Promise<SolicitudPagoResponse> {
    const errores = validarComoSandbox(req);
    if (errores.length) {
      const cuerpo = { statusCode: 400, message: { response: { message: errores, error: 'Bad Request', statusCode: 400 } } };
      throw new ErrorDeuna(`DEUNA respondió 400 en /payment/request: ${errores.join(' | ')}`, false, 400, cuerpo);
    }
    const transactionId = randomUUID();
    const deeplink = `https://pagar.deuna.app/mock/merchant?id=${transactionId.slice(0, 12).toUpperCase()}`;
    const respuesta: SolicitudPagoResponse = {
      transactionId,
      status: '1',
      // Como el sandbox: sin qrFormat devuelve PNG.
      ...(FORMATOS_CON_QR.includes(req.format) ? { qr: await QRCode.toDataURL(deeplink, { margin: 1, width: 300 }) } : {}),
      ...(FORMATOS_CON_ENLACE.includes(req.format) ? { deeplink } : {}),
      ...(FORMATOS_CON_CODIGO.includes(req.format) ? { numericCode: String(randomInt(0, 1_000_000)).padStart(6, '0') } : {}),
    };
    const datos = leer();
    datos[transactionId] = {
      transactionId,
      internalTransactionReference: req.internalTransactionReference,
      amount: req.amount,
      status: 'PENDING',
      transferNumber: '',
      date: '',
      description: req.detail,
    };
    guardar(datos);
    await registrar({
      direccion: 'SALIDA',
      endpoint: 'POST /sandbox/v1/payment/request (mock)',
      referencia: req.internalTransactionReference,
      httpStatus: 200,
      request: req,
      response: respuesta,
      duracionMs: 0,
    });
    return respuesta;
  }

  async consultarPago(transactionId: string, referencia: string): Promise<InfoPagoResponse> {
    const t = leer()[transactionId];
    const vacia = { internalTransactionReference: '', amount: 0, transferNumber: '', date: '', branchId: '', posId: '', description: '', ordererName: '', ordererIdentification: '' };
    let respuesta: InfoPagoResponse;
    if (!t) {
      respuesta = { ...vacia, status: 'NOT_FOUND', transactionId: '', currency: '', description: 'The reference does not exist.' };
    } else if (t.status === 'PENDING') {
      respuesta = { ...vacia, status: 'PENDING', transactionId, currency: 'USD' };
    } else {
      respuesta = {
        status: t.status,
        internalTransactionReference: t.internalTransactionReference,
        amount: String(t.amount), // como el sandbox: texto en /payment/info
        transactionId,
        transferNumber: t.transferNumber,
        date: t.date,
        branchId: '10810',
        posId: '11820',
        currency: 'USD',
        description: t.description,
        ordererName: 'CLIENTE PRUEBA MOCK',
        ordererIdentification: '9999999999',
      };
    }
    await registrar({
      direccion: 'SALIDA',
      endpoint: 'POST /sandbox/v1/payment/info (mock)',
      referencia,
      httpStatus: 200,
      request: { idTransacionReference: transactionId, idType: '0' },
      response: respuesta,
      duracionMs: 0,
    });
    return respuesta;
  }
}

/** Reglas que el sandbox real aplica (respuesta 400 observada el 2026-11-30). */
export function validarComoSandbox(req: SolicitudPagoRequest): string[] {
  const errores: string[] = [];
  const permitidos = ['pointOfSale', 'qrType', 'amount', 'detail', 'internalTransactionReference', 'format', 'expiredTime'];
  for (const campo of Object.keys(req)) {
    if (!permitidos.includes(campo)) errores.push(`property ${campo} should not exist`);
  }
  if (req.qrType === 'dynamic' && (req.format === '3' || req.format === '4') && (req.expiredTime ?? 720) > MAX_MINUTOS_CON_CODIGO) {
    errores.push(`Expired time must not exceed 3 minutes when format is "3" or "4" and qrType is "DYNAMIC".`);
  }
  return errores;
}

/**
 * Simula el pago en la app DEUNA: marca la transacción como aprobada
 * (con `amount` distinto si se quiere probar un monto que no cuadra)
 * y devuelve el payload del webhook que DEUNA enviaría.
 */
export function pagarMock(
  transactionId: string,
  opciones: { amount?: number; status?: EstadoInfo; soloPayload?: boolean } = {},
): WebhookPayload {
  const datos = leer();
  const t = datos[transactionId];
  if (!t) throw new Error(`La transacción ${transactionId} no existe en el mock`);
  if (!opciones.soloPayload) {
    if (t.status === 'PENDING') {
      t.transferNumber = String(randomInt(100_000_000, 999_999_999));
      t.date = fechaDeuna();
    }
    t.status = opciones.status ?? 'APPROVED';
    if (opciones.amount !== undefined) t.amount = opciones.amount;
    guardar(datos);
  }
  return {
    status: 'SUCCESS',
    amount: opciones.amount ?? t.amount,
    idTransaction: t.transactionId,
    internalTransactionReference: t.internalTransactionReference,
    transferNumber: t.transferNumber || '000000000',
    date: t.date || fechaDeuna(),
    branchId: '10810',
    posId: '11820',
    currency: 'USD',
    description: t.description,
    customerIdentification: '9999999999',
    customerFullName: 'CLIENTE PRUEBA MOCK',
  };
}
