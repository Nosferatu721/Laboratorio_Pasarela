/**
 * internalTransactionReference de DEUNA: 'DN' + crédito + 'C' + consecutivo + 'T' + sello.
 * Ejemplo: DN1043C1TSNX1Q2.
 *
 * El sello (segundos desde 1970 en base 36) evita repetir referencias en el
 * sandbox de DEUNA cuando la BD del laboratorio se recrea y los consecutivos
 * vuelven a empezar en 1. DEUNA admite hasta 36 caracteres; aquí caben de sobra
 * (celuya.deuna_orden.internal_ref es VARCHAR(36)).
 */
export const PATRON_REFERENCIA = /^DN(\d{1,9})C(\d{1,5})T([0-9A-Z]{1,8})$/;
export const LARGO_MAXIMO_REFERENCIA = 36;

export function crearReferencia(creditoId: number, consecutivo: number, ahora: Date = new Date()): string {
  const sello = Math.floor(ahora.getTime() / 1000).toString(36).toUpperCase();
  const ref = `DN${creditoId}C${consecutivo}T${sello}`;
  if (!PATRON_REFERENCIA.test(ref) || ref.length > LARGO_MAXIMO_REFERENCIA) {
    throw new Error(`Referencia inválida para DEUNA: ${ref}`);
  }
  return ref;
}

export function esReferencia(texto: string): boolean {
  return PATRON_REFERENCIA.test(texto);
}
