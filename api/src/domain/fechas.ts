/**
 * Fechas en hora de Ecuador (-05:00, sin horario de verano).
 * La BD también corre en -05:00, así que las cadenas 'YYYY-MM-DD' y
 * 'YYYY-MM-DD HH:MM:SS' que devuelve mysql2 (dateStrings) ya están en esa hora.
 */
const ZONA = 'America/Guayaquil';

const formatoDia = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día de hoy en Ecuador como 'YYYY-MM-DD' (comparable como texto con las fechas de la BD). */
export function hoyEcuador(ahora: Date = new Date()): string {
  return formatoDia.format(ahora);
}

/** 'YYYY-MM-DD HH:MM:SS' en hora de Ecuador -> Date. */
export function desdeSqlEcuador(texto: string): Date {
  return new Date(`${texto.replace(' ', 'T')}-05:00`);
}

/** Date -> ISO con offset de Ecuador, p. ej. '2026-12-07T23:59:59-05:00' (para la API). */
export function isoEcuador(fecha: Date): string {
  const local = new Date(fecha.getTime() - 5 * 3600_000);
  return `${local.toISOString().slice(0, 19)}-05:00`;
}

/** 'YYYY-MM-DD HH:MM:SS' (Ecuador) -> ISO con offset, o null. */
export function sqlAIso(texto: string | null): string | null {
  return texto ? isoEcuador(desdeSqlEcuador(texto)) : null;
}

/**
 * DEUNA envía las fechas como '9/30/2025, 12:57:55 PM' (formato en-US, sin zona).
 * Se asume hora de Ecuador. Devuelve 'YYYY-MM-DD HH:MM:SS' o null si no se reconoce.
 */
export function fechaDeunaASql(texto: string | undefined | null): string | null {
  if (!texto) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)$/i.exec(texto.trim());
  if (!m) return null;
  const [, mes, dia, anio, h, min, seg, ampm] = m as unknown as string[];
  let hora = Number(h) % 12;
  if (ampm!.toUpperCase() === 'PM') hora += 12;
  const dos = (n: string | number) => String(n).padStart(2, '0');
  return `${anio}-${dos(mes!)}-${dos(dia!)} ${dos(hora)}:${min}:${seg}`;
}
