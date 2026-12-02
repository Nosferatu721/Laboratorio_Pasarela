import { z } from 'zod';

const esquema = z
  .object({
    DB_HOST: z.string().min(1).default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().positive().default(3307),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().min(1),

    /** mock: DEUNA simulado. sandbox: ambiente de pruebas real de DEUNA. (Producción no existe en el laboratorio.) */
    DEUNA_MODE: z.enum(['mock', 'sandbox']).default('mock'),
    /** Prefijo de los endpoints: <DEUNA_API_URL>/payment/request, /payment/info. */
    DEUNA_API_URL: z.url().default('https://apis-merchant.pdn.deunalab.com/sandbox/v1'),
    DEUNA_API_KEY: z.string().default(''),
    DEUNA_API_SECRET: z.string().default(''),
    DEUNA_POS: z.string().default(''),
    /** "2" = QR + enlace (hasta 720 min); "4" = QR + código de 6 dígitos, solo 3 min (el sandbox no acepta "5"). */
    DEUNA_FORMAT: z.enum(['0', '1', '2', '3', '4', '5']).default('2'),
    /** Vacío = no se envía (el sandbox rechaza qrFormat). */
    DEUNA_QR_FORMAT: z.enum(['', 'pngQr300x300_bw_onlyPOS', 'svgQr300x300_color', 'svgQr300x300_bw']).default(''),
    /** Minutos de vida del cobro. Con format "3" o "4" se recorta a 3 (regla del sandbox). */
    DEUNA_EXPIRED_MIN: z.coerce.number().int().min(1).max(720).default(20),
    DEUNA_TIMEOUT_MS: z.coerce.number().int().min(1000).default(8000),

    WEBHOOK_HEADER: z.string().min(1).max(50).default('x-celya-webhook'),
    WEBHOOK_TOKEN: z.string().max(100).default(''),

    /** El polling consulta a DEUNA solo si la orden tiene al menos estos segundos… */
    POLL_DESPUES_S: z.coerce.number().int().min(0).default(15),
    /** …y no se consultó en los últimos N segundos. */
    POLL_CADA_S: z.coerce.number().int().min(1).default(10),
  })
  .superRefine((env, ctx) => {
    if (env.DEUNA_MODE === 'sandbox') {
      for (const clave of ['DEUNA_API_KEY', 'DEUNA_API_SECRET', 'DEUNA_POS'] as const) {
        if (!env[clave]) {
          ctx.addIssue({ code: 'custom', path: [clave], message: 'Obligatoria con DEUNA_MODE=sandbox' });
        }
      }
      // Candado del laboratorio: nunca cobrar dinero real por accidente.
      if (!new URL(env.DEUNA_API_URL).pathname.startsWith('/sandbox/')) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEUNA_API_URL'],
          message: 'El laboratorio solo habla con el sandbox de DEUNA (la ruta debe empezar con /sandbox/)',
        });
      }
    }
  });

export type Config = z.infer<typeof esquema>;

let cache: Config | undefined;

/** Lee y valida process.env una sola vez por instancia de la Lambda. */
export function config(): Config {
  if (!cache) {
    const r = esquema.safeParse(process.env);
    if (!r.success) {
      // Solo nombres de variables y mensajes: nunca los valores.
      const detalle = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new Error(`Configuración inválida: ${detalle}`);
    }
    cache = r.data;
  }
  return cache;
}
