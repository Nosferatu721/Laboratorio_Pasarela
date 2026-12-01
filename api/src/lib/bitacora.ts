import { ejecutar, obtenerPool } from './db';

export interface EntradaBitacora {
  direccion: 'ENTRADA' | 'SALIDA';
  endpoint: string;
  referencia?: string | null;
  httpStatus?: number | null;
  request?: unknown;
  response?: unknown;
  duracionMs?: number;
}

const CLAVE_SENSIBLE = /secret|api[-_]?key|token|password|authorization/i;

/**
 * Copia segura para guardar: oculta claves sensibles y recorta el QR
 * (un data URI de decenas de KB que no aporta nada en la bitácora).
 */
export function sanear(valor: unknown, profundidad = 0): unknown {
  if (valor === null || typeof valor !== 'object' || profundidad > 6) return valor;
  if (Array.isArray(valor)) return valor.map((v) => sanear(v, profundidad + 1));
  const salida: Record<string, unknown> = {};
  for (const [clave, v] of Object.entries(valor)) {
    if (CLAVE_SENSIBLE.test(clave)) salida[clave] = '[oculto]';
    else if (clave === 'qr' && typeof v === 'string') salida[clave] = `[qr: ${v.length} caracteres]`;
    else salida[clave] = sanear(v, profundidad + 1);
  }
  return salida;
}

/** Inserta en celuya.gwrecaudotr. Nunca lanza: un fallo de bitácora no debe tumbar un pago. */
export async function registrar(e: EntradaBitacora): Promise<void> {
  try {
    await ejecutar(
      obtenerPool(),
      `INSERT INTO celuya.gwrecaudotr
         (canal, direccion, endpoint, referencia, http_status, request, response, duracion_ms)
       VALUES ('DEUNA', ?, ?, ?, ?, ?, ?, ?)`,
      [
        e.direccion,
        e.endpoint.slice(0, 120),
        e.referencia?.slice(0, 60) ?? null,
        e.httpStatus ?? null,
        e.request === undefined ? null : JSON.stringify(sanear(e.request)),
        e.response === undefined ? null : JSON.stringify(sanear(e.response)),
        e.duracionMs ?? null,
      ],
    );
  } catch (error) {
    console.error('No se pudo escribir la bitácora:', (error as Error).message);
  }
}
