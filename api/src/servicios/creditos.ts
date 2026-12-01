import type { Cuota } from '../domain/cuotas';
import { aCentavos } from '../domain/dinero';
import { type Db, fila, filas } from '../lib/db';

export const ESTADO_ACTIVO = 37;
export const ESTADO_PAGADO = 38;

export interface Credito {
  id: number;
  estadoId: number;
  tipoEquipo: 'CELULAR' | 'TV';
  equipo: string;
  serial: string;
  tag: string;
  nombreCliente: string;
}

interface FilaCredito {
  id: number;
  estado_id: number;
  tipo_equipo: 'CELULAR' | 'TV';
  equipo: string;
  imei: string;
  tag: string;
  primer_nombre: string;
}

interface FilaCuota {
  id: number;
  numero_cuota: number;
  fecha_pago: string;
  valor_cuota: string;
  interes: string;
  capital: string;
  pago_acumulado_interes: string;
  pago_acumulado_capital: string;
}

/** Igual que el boceto: sin espacios y en mayúsculas. */
export const normalizarSerial = (s: string): string => s.trim().toUpperCase().replace(/\s+/g, '');

const SELECT_CREDITO = `
  SELECT c.id, c.estado_id, c.tipo_equipo, c.equipo, c.imei, c.tag, t.primer_nombre
    FROM celya.credito c
    JOIN celya.tercero t ON t.id = c.tercero_id`;

const aCredito = (f: FilaCredito): Credito => ({
  id: f.id,
  estadoId: f.estado_id,
  tipoEquipo: f.tipo_equipo,
  equipo: f.equipo,
  serial: f.imei,
  tag: f.tag,
  nombreCliente: f.primer_nombre,
});

/** Crédito activo (37) que coincide con cédula Y serial. `bloquear` = SELECT … FOR UPDATE. */
export async function buscarCreditoActivo(
  db: Db,
  cedula: string,
  serial: string,
  bloquear = false,
): Promise<Credito | undefined> {
  const f = await fila<FilaCredito>(
    db,
    `${SELECT_CREDITO}
      WHERE t.numero_documento = ? AND c.imei = ? AND c.estado_id = ?
      ${bloquear ? 'FOR UPDATE' : ''}`,
    [cedula, normalizarSerial(serial), ESTADO_ACTIVO],
  );
  return f && aCredito(f);
}

export async function cargarCredito(db: Db, id: number, bloquear = false): Promise<Credito | undefined> {
  const f = await fila<FilaCredito>(db, `${SELECT_CREDITO} WHERE c.id = ? ${bloquear ? 'FOR UPDATE' : ''}`, [id]);
  return f && aCredito(f);
}

export async function cargarCuotas(db: Db, creditoId: number, bloquear = false): Promise<Cuota[]> {
  const rows = await filas<FilaCuota>(
    db,
    `SELECT id, numero_cuota, fecha_pago, valor_cuota, interes, capital,
            pago_acumulado_interes, pago_acumulado_capital
       FROM celya.pago_programado
      WHERE credito_id = ? AND eliminado = 0
      ORDER BY numero_cuota
      ${bloquear ? 'FOR UPDATE' : ''}`,
    [creditoId],
  );
  return rows.map((r) => ({
    id: r.id,
    numero: r.numero_cuota,
    fechaPago: r.fecha_pago,
    valor: aCentavos(r.valor_cuota),
    interes: aCentavos(r.interes),
    capital: aCentavos(r.capital),
    abonadoInteres: aCentavos(r.pago_acumulado_interes),
    abonadoCapital: aCentavos(r.pago_acumulado_capital),
  }));
}
