/**
 * Dinero en centavos enteros.
 *
 * mysql2 devuelve los DECIMAL como texto ("22.37") y JavaScript suma con
 * coma flotante (0.1 + 0.2 = 0.30000000000000004). En lambda-recaudos eso
 * produjo '0.00000' + 22.37 = '0.0000022.37'. Aquí todo cálculo se hace en
 * centavos (enteros) y solo se convierte en los bordes: BD, DEUNA y API.
 */
export type Centavos = number;

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/** "22.37" | "22.370" | 22.37 -> 2237. Rechaza más de 2 decimales significativos. */
export function aCentavos(valor: string | number): Centavos {
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) throw new Error(`Monto no finito: ${valor}`);
    const centavos = Math.round(valor * 100);
    if (Math.abs(valor * 100 - centavos) > 1e-6) {
      throw new Error(`Monto con más de 2 decimales: ${valor}`);
    }
    return centavos;
  }
  const m = DECIMAL.exec(valor.trim());
  if (!m) throw new Error(`Monto inválido: "${valor}"`);
  const [, signo, enteros = '0', decimales = ''] = m;
  if (/[1-9]/.test(decimales.slice(2))) {
    throw new Error(`Monto con más de 2 decimales: "${valor}"`);
  }
  const centavos = Number(enteros) * 100 + Number(decimales.slice(0, 2).padEnd(2, '0'));
  return signo ? -centavos : centavos;
}

/** 2237 -> "22.37" (para SQL y para la bitácora). */
export function aDecimal(centavos: Centavos): string {
  esEntero(centavos);
  const abs = Math.abs(centavos);
  const texto = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  return centavos < 0 ? `-${texto}` : texto;
}

/** 2237 -> 22.37 (DEUNA recibe `amount` como número). */
export function aNumero(centavos: Centavos): number {
  return Number(aDecimal(centavos));
}

export function esEntero(centavos: Centavos): void {
  if (!Number.isSafeInteger(centavos)) {
    throw new Error(`Se esperaban centavos enteros y llegó ${centavos}`);
  }
}
