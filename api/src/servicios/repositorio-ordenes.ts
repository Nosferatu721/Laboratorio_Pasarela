import { type Db, fila } from '../lib/db';

export type EstadoOrden = 'CREADA' | 'PENDIENTE' | 'APLICADA' | 'EXPIRADA' | 'FALLIDA' | 'ANULADA';

export interface FilaOrden {
  id: number;
  internal_ref: string;
  credito_id: number;
  consecutivo: number;
  monto: string;
  estado: EstadoOrden;
  deuna_transaction_id: string | null;
  transfer_number: string | null;
  numeric_code: string | null;
  deeplink: string | null;
  qr: string | null;
  expira_en: string | null;
  ultima_consulta_en: string | null;
  aplicada_en: string | null;
  detalle_error: string | null;
  creado_en: string;
}

export async function cargarOrden(db: Db, ref: string, bloquear = false): Promise<FilaOrden | undefined> {
  return fila<FilaOrden>(
    db,
    `SELECT * FROM celuya.deuna_orden WHERE internal_ref = ? ${bloquear ? 'FOR UPDATE' : ''}`,
    [ref],
  );
}
