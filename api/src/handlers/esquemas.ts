import { z } from 'zod';
import { PATRON_REFERENCIA } from '../domain/referencia';

/*
 * Cuerpos de las peticiones. Los handlers los usan para validar y src/docs/openapi.ts
 * los convierte a JSON Schema para Swagger: el contrato y la validación no se separan.
 */

export const cedula = z
  .string()
  .trim()
  .regex(/^\d{10}$/, 'La cédula debe tener 10 dígitos.')
  .meta({ description: 'Cédula del cliente (10 dígitos).', example: '9900001043' });

/** Todos los montos de la API van en centavos enteros: 2237 = $22,37. */
export const centavos = z
  .number()
  .int('El monto va en centavos enteros.')
  .positive()
  .meta({ description: 'Monto en centavos enteros: 2237 = $22,37.', example: 2237 });

export const referencia = z
  .string()
  .regex(PATRON_REFERENCIA, 'Referencia inválida.')
  .meta({ description: 'internalTransactionReference de la orden: DN + crédito + C + consecutivo + T + sello.', example: 'DN1043C1TSNX1Q2' });

export const cuerpoConsulta = z.object({ cedula });

export const cuerpoCrearOrden = z.object({ cedula, monto: centavos });

// Solo se exige lo que se usa; el resto del payload se guarda tal cual en la bitácora.
// amount no se usa (el monto se verifica con /payment/info), así que no se exige su tipo.
export const cuerpoWebhook = z.looseObject({
  status: z.string().meta({ description: 'Solo SUCCESS se procesa; cualquier otro valor se ignora.', example: 'SUCCESS' }),
  idTransaction: z.string().min(1).max(36).meta({ description: 'transactionId de DEUNA.' }),
  internalTransactionReference: z.string().min(1).max(36).meta({ description: 'Referencia de la orden (DN…).', example: 'DN1043C1TSNX1Q2' }),
});

export const cuerpoMockPagar = z.object({
  referencia,
  monto: centavos.optional().meta({ description: 'Para probar un pago que no cuadra con la orden.' }),
  estado: z.enum(['APPROVED', 'REVERSED', 'REVERSED_FAILED']).optional().meta({ description: 'Por defecto APPROVED.' }),
  soloPayload: z.boolean().optional().meta({ description: 'true = solo arma el payload del webhook, sin marcar la transacción como pagada.' }),
});
