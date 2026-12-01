import { z } from 'zod';
import { normalizarSerial } from '../servicios/creditos';

export const cedula = z.string().trim().regex(/^\d{10}$/, 'La cédula debe tener 10 dígitos.');

/** IMEI del celular o serial de la TV. */
export const serial = z
  .string()
  .transform(normalizarSerial)
  .pipe(z.string().min(6, 'Revisa el IMEI o serial (mínimo 6 caracteres).').max(20, 'El IMEI o serial es demasiado largo.'));

/** Todos los montos de la API van en centavos enteros: 2237 = $22,37. */
export const centavos = z.number().int('El monto va en centavos enteros.').positive();
