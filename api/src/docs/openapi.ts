import { z } from 'zod';
import { cuerpoConsulta, cuerpoCrearOrden, cuerpoMockPagar, cuerpoWebhook, referencia } from '../handlers/esquemas';

/*
 * Contrato OpenAPI 3.1 de la Lambda, para Swagger UI (GET /docs).
 * Los cuerpos de las peticiones son los mismos esquemas de Zod que validan los handlers.
 * Las respuestas se describen aquí; deben coincidir con web/src/app/core/modelos.ts.
 */

const fechaIso = z.string().meta({ description: 'Fecha ISO 8601 en -05:00.', example: '2026-12-03T10:20:00-05:00' });
const centavos = z.number().int().meta({ description: 'Centavos enteros.' });

const errorApi = z
  .object({
    error: z.object({
      codigo: z.string().meta({ example: 'DATOS_INVALIDOS' }),
      mensaje: z.string(),
      detalle: z.unknown().optional().meta({ description: 'En DATOS_INVALIDOS: lista de { campo, mensaje }.' }),
    }),
  });

const consulta = z
  .object({
    credito: z.object({ id: z.number().int(), equipo: z.string(), tipoEquipo: z.enum(['CELULAR', 'TV']) }),
    cliente: z.object({ nombre: z.string() }),
    resumen: z.object({
      vencido: centavos,
      cuotasVencidas: z.number().int(),
      proximaCuota: z.object({ numero: z.number().int(), fecha: z.string(), valor: centavos }).nullable(),
      saldoTotal: centavos,
      cuotasPendientes: z.number().int(),
    }),
    rango: z.object({ minimo: centavos, maximo: centavos }).meta({ description: 'Valores que acepta POST /ordenes.' }),
    ordenPendiente: z
      .object({ referencia: z.string(), expiraEn: fechaIso })
      .nullable()
      .meta({ description: 'Cobro vigente que el portal puede retomar.' }),
  });

const ordenCampos = {
  referencia: z.string().meta({ example: 'DN1043C1TSNX1Q2' }),
  estado: z.enum(['CREADA', 'PENDIENTE', 'APLICADA', 'EXPIRADA', 'FALLIDA', 'ANULADA']),
  monto: centavos,
  expiraEn: fechaIso.nullable().meta({ description: 'Vencimiento del QR.' }),
  numericCode: z.string().nullable().meta({ description: 'Código de 6 dígitos (solo format 3/4 y mientras esté PENDIENTE).' }),
  codigoExpiraEn: fechaIso.nullable(),
  deeplink: z.string().nullable().meta({ description: 'Enlace de pago DEUNA (solo PENDIENTE).' }),
  qr: z.string().nullable().meta({ description: 'QR como data URL (solo PENDIENTE).' }),
  aplicadaEn: fechaIso.nullable(),
  candado: z.object({ accion: z.enum(['ACTIVAR', 'INACTIVAR']), expiraEn: fechaIso.nullable() }).nullable(),
  creditoPagado: z.boolean(),
  deunaTransactionId: z.string().nullable(),
  numeroTransferencia: z.string().nullable().meta({ description: 'Número de transferencia de DEUNA (transferNumber) del pago aplicado; null si la orden no está APLICADA.' }),
  detalleError: z.string().nullable(),
};
const orden = z.object(ordenCampos);

const ordenVerificada = z
  .object({
    ...ordenCampos,
    verificacion: z.object({
      resultado: z.enum(['APLICADA', 'YA_APLICADA', 'PENDIENTE', 'EXPIRADA', 'RECHAZADA', 'NO_EXISTE', 'SIN_TRANSACCION', 'ESPERA', 'ERROR_DEUNA']),
      motivo: z.string().optional(),
      abonos: z.number().int().optional(),
      excedente: z.number().optional(),
      candado: z.enum(['ACTIVAR', 'INACTIVAR']).nullable().optional(),
    }),
  });

const respuestaWebhook = z
  .object({
    recibido: z.boolean(),
    resultado: z.enum(['APLICADA', 'YA_APLICADA', 'PENDIENTE', 'EXPIRADA', 'RECHAZADA', 'NO_EXISTE', 'SIN_TRANSACCION', 'IGNORADO', 'REINTENTAR']),
    motivo: z.string().optional(),
  })
  .loose();

const respuestaMock = z
  .object({ webhook: z.record(z.string(), z.unknown()).meta({ description: 'Payload que DEUNA enviaría a POST /webhook/deuna.' }) });

/** Convierte un esquema de Zod a JSON Schema 2020-12 (el de OpenAPI 3.1), sin la clave $schema. */
function esquema(s: z.ZodType, io: 'input' | 'output' = 'output'): Record<string, unknown> {
  const { $schema: _, ...resto } = z.toJSONSchema(s, { io }) as Record<string, unknown>;
  return resto;
}

const ref = (id: string) => ({ $ref: `#/components/schemas/${id}` });
const cuerpo = (s: z.ZodType) => ({ required: true, content: { 'application/json': { schema: esquema(s, 'input') } } });
const ok = (descripcion: string, id: string) => ({ description: descripcion, content: { 'application/json': { schema: ref(id) } } });
const error = (descripcion: string) => ({ description: descripcion, content: { 'application/json': { schema: ref('Error') } } });

const E400 = error('CUERPO_VACIO, JSON_INVALIDO o DATOS_INVALIDOS.');
const E500 = error('ERROR_INTERNO.');
const parametroRef = {
  name: 'ref',
  in: 'path',
  required: true,
  schema: esquema(referencia),
};

export function construirOpenApi(webhookHeader: string): Record<string, unknown> {
  const componentes = { Error: errorApi, Consulta: consulta, Orden: orden, OrdenVerificada: ordenVerificada, RespuestaWebhook: respuestaWebhook, RespuestaMock: respuestaMock };

  return {
    openapi: '3.1.0',
    info: {
      title: 'Pasarela DEUNA · laboratorio',
      version: '0.1.0',
      description:
        'Lambda del laboratorio de pagos con DEUNA. Todos los montos van en **centavos enteros** (2237 = $22,37). ' +
        'Los errores usan códigos HTTP reales y el cuerpo `{ error: { codigo, mensaje, detalle? } }`.',
    },
    tags: [
      { name: 'Portal', description: 'Lo que usa el portal Angular.' },
      { name: 'DEUNA', description: 'Notificaciones de DEUNA.' },
      { name: 'Mock', description: 'Solo con DEUNA_MODE=mock.' },
    ],
    paths: {
      '/consulta': {
        post: {
          tags: ['Portal'],
          summary: 'Resumen de deuda por cédula',
          description: 'Busca el crédito activo de la cédula (máximo uno por cliente) y devuelve vencido, próxima cuota, rango permitido y el cobro vigente si existe.',
          requestBody: cuerpo(cuerpoConsulta),
          responses: { 200: ok('Crédito encontrado.', 'Consulta'), 400: E400, 404: error('CREDITO_NO_ENCONTRADO.'), 500: E500 },
        },
      },
      '/ordenes': {
        post: {
          tags: ['Portal'],
          summary: 'Crear orden y cobro DEUNA',
          description: 'Vuelve a identificar al cliente por cédula, crea la orden y pide el cobro a DEUNA (POST /payment/request). Anula la orden PENDIENTE anterior del crédito.',
          requestBody: cuerpo(cuerpoCrearOrden),
          responses: {
            201: ok('Orden creada con QR y enlace.', 'Orden'),
            400: E400,
            404: error('CREDITO_NO_ENCONTRADO.'),
            422: error('MONTO_FUERA_DE_RANGO (detalle.rango trae el mínimo y el máximo).'),
            502: error('DEUNA_NO_DISPONIBLE.'),
            500: E500,
          },
        },
      },
      '/ordenes/{ref}': {
        get: {
          tags: ['Portal'],
          summary: 'Estado de la orden (polling)',
          description: 'Si sigue PENDIENTE, consulta /payment/info como respaldo del webhook (con al menos POLL_DESPUES_S de antigüedad y sin consulta en los últimos POLL_CADA_S). No se guarda en la bitácora.',
          parameters: [parametroRef],
          responses: { 200: ok('Orden.', 'Orden'), 400: error('REFERENCIA_INVALIDA.'), 404: error('ORDEN_NO_ENCONTRADA.'), 500: E500 },
        },
      },
      '/ordenes/{ref}/verificar': {
        post: {
          tags: ['Portal'],
          summary: '«Ya pagué, verificar»',
          description: 'Consulta /payment/info de inmediato y aplica el pago si DEUNA lo reporta APPROVED. Responde ESPERA, sin consultar a DEUNA, si hubo otra consulta (de verificar o del polling) en los últimos 30 s o si la orden no está PENDIENTE.',
          parameters: [parametroRef],
          responses: { 200: ok('Orden y resultado de la verificación.', 'OrdenVerificada'), 400: error('REFERENCIA_INVALIDA.'), 404: error('ORDEN_NO_ENCONTRADA.'), 500: E500 },
        },
      },
      '/webhook/deuna': {
        post: {
          tags: ['DEUNA'],
          summary: 'Webhook de pago de DEUNA',
          description:
            'DEUNA avisa un pago. No se cree a ciegas: se confirma con /payment/info antes de aplicar. ' +
            'Solo status SUCCESS se procesa. Acepta campos adicionales (se guardan en la bitácora).',
          security: [{ webhookToken: [] }],
          requestBody: cuerpo(cuerpoWebhook),
          responses: {
            200: ok('Recibido (aunque no se aplique: reintentar no cambiaría nada).', 'RespuestaWebhook'),
            400: E400,
            401: error('NO_AUTORIZADO: el header no coincide o no hay WEBHOOK_TOKEN configurado.'),
            503: ok('DEUNA no respondió al verificar: DEUNA reintenta (resultado REINTENTAR).', 'RespuestaWebhook'),
            500: E500,
          },
        },
      },
      '/mock/deuna/pagar': {
        post: {
          tags: ['Mock'],
          summary: 'Simular que el cliente pagó en la app DEUNA',
          description: 'Marca la transacción del mock como pagada y devuelve el payload del webhook. No llama al webhook: para eso, `npm run simular -- <ref>`.',
          requestBody: cuerpo(cuerpoMockPagar),
          responses: {
            200: ok('Payload del webhook.', 'RespuestaMock'),
            400: E400,
            404: error('NO_DISPONIBLE (DEUNA_MODE no es mock) u ORDEN_NO_ENCONTRADA.'),
            409: error('SIN_TRANSACCION: la orden no tiene cobro en DEUNA.'),
            500: E500,
          },
        },
      },
    },
    components: {
      schemas: Object.fromEntries(Object.entries(componentes).map(([id, s]) => [id, esquema(s)])),
      securitySchemes: {
        webhookToken: { type: 'apiKey', in: 'header', name: webhookHeader, description: 'Token configurado en el portal de DEUNA (WEBHOOK_TOKEN).' },
      },
    },
  };
}
