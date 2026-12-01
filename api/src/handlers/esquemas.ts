import { z } from 'zod';

export const cedula = z.string().trim().regex(/^\d{10}$/, 'La cédula debe tener 10 dígitos.');

/** Todos los montos de la API van en centavos enteros: 2237 = $22,37. */
export const centavos = z.number().int('El monto va en centavos enteros.').positive();
