import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import type { z } from 'zod';
import { registrar } from './bitacora';

/** Error con código HTTP y código de negocio estable para el portal. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensaje: string,
    readonly detalle?: unknown,
  ) {
    super(mensaje);
  }
}

export type Respuesta = { statusCode: number; headers: Record<string, string>; body: string };

export function json(statusCode: number, cuerpo: unknown): Respuesta {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    body: JSON.stringify(cuerpo),
  };
}

export function leerJson(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) throw new HttpError(400, 'CUERPO_VACIO', 'La petición no trae cuerpo.');
  const texto = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    return JSON.parse(texto);
  } catch {
    throw new HttpError(400, 'JSON_INVALIDO', 'El cuerpo no es un JSON válido.');
  }
}

export function validar<T extends z.ZodType>(esquema: T, datos: unknown): z.infer<T> {
  const r = esquema.safeParse(datos);
  if (!r.success) {
    throw new HttpError(
      400,
      'DATOS_INVALIDOS',
      'Revisa los datos enviados.',
      r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
    );
  }
  return r.data;
}

/** Contexto que el handler puede completar para la bitácora. */
export interface Contexto {
  referencia?: string;
}

interface Opciones {
  /** Guarda request y response en celuya.gwrecaudotr (no se usa en el polling). */
  bitacora?: boolean;
}

/**
 * Envuelve un handler: convierte HttpError en respuestas JSON, oculta los
 * errores internos y registra la entrada en la bitácora.
 * A diferencia de lambda-recaudos, los errores usan códigos HTTP reales.
 */
export function manejar(
  nombre: string,
  fn: (event: APIGatewayProxyEventV2, ctx: Contexto) => Promise<Respuesta>,
  opciones: Opciones = {},
): (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyResultV2> {
  return async (event) => {
    const inicio = Date.now();
    const ctx: Contexto = {};
    let respuesta: Respuesta;
    try {
      respuesta = await fn(event, ctx);
    } catch (error) {
      if (error instanceof HttpError) {
        respuesta = json(error.status, {
          error: { codigo: error.codigo, mensaje: error.message, detalle: error.detalle },
        });
      } else {
        console.error(`[${nombre}] error no controlado:`, error);
        respuesta = json(500, {
          error: { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado. Intenta de nuevo.' },
        });
      }
    }
    if (opciones.bitacora) {
      let request: unknown = null;
      try {
        request = event.body ? JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body) : null;
      } catch {
        request = { cuerpoNoJson: true };
      }
      await registrar({
        direccion: 'ENTRADA',
        endpoint: `${event.requestContext.http.method} ${event.rawPath}`,
        referencia: ctx.referencia ?? null,
        httpStatus: respuesta.statusCode,
        request,
        response: JSON.parse(respuesta.body),
        duracionMs: Date.now() - inicio,
      });
    }
    return respuesta;
  };
}
