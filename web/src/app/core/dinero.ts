/** Utilidades de dinero y fechas para la interfaz (montos en centavos enteros). */

const dinero = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const diaCorto = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' });
const diaLargo = new Intl.DateTimeFormat('es-EC', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Guayaquil',
});

/** 2237 -> "$22,37" */
export function formatear(centavos: number): string {
  return dinero.format(centavos / 100);
}

/**
 * Lee lo que el cliente escribe en «Valor a pagar» y lo pasa a centavos.
 * Acepta "22,37", "22.37", "1.234,50" y "1,234.50".
 * Devuelve null si está vacío y NaN si no es un monto válido (más de 2 decimales, letras…).
 */
export function leerMonto(texto: string): number | null {
  const crudo = texto.trim().replace(/\s/g, '').replace(/^\$/, '');
  if (!crudo) return null;
  let limpio: string;
  if (crudo.includes(',') && crudo.includes('.')) {
    limpio =
      crudo.lastIndexOf(',') > crudo.lastIndexOf('.')
        ? crudo.replaceAll('.', '').replace(',', '.')
        : crudo.replaceAll(',', '');
  } else {
    limpio = crudo.replace(',', '.');
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(limpio);
  if (!m) return Number.NaN;
  // Sin coma flotante: enteros * 100 + decimales.
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** 'YYYY-MM-DD' o ISO -> "7 dic" */
export function fechaCorta(fecha: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? new Date(`${fecha}T12:00:00-05:00`) : new Date(fecha);
  return quitarPuntoMes(diaCorto.format(d));
}

/** "7 dic." -> "7 dic" (solo el punto de la abreviatura del mes). */
const quitarPuntoMes = (t: string) => t.replace(/([a-záéíóú]{3,4})\./i, '$1');

/** ISO -> "30 nov 2026, 23:44" */
export function fechaLarga(iso: string): string {
  return quitarPuntoMes(diaLargo.format(new Date(iso)));
}

/** 9900001043 -> "99•••••043" */
export function enmascararCedula(cedula: string): string {
  return cedula.length < 6 ? cedula : `${cedula.slice(0, 2)}•••••${cedula.slice(-3)}`;
}

/** Segundos -> "02:41" */
export function reloj(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** "153204" -> "153 204" */
export function codigoLegible(codigo: string): string {
  return codigo.length === 6 ? `${codigo.slice(0, 3)} ${codigo.slice(3)}` : codigo;
}
