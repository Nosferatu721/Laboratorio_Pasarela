/**
 * Contratos de la Lambda del laboratorio (api/src/handlers).
 * Todos los montos van en centavos enteros: 2237 = $22,37.
 */

export type TipoEquipo = 'CELULAR' | 'TV';

export interface Consulta {
  credito: { id: number; equipo: string; tipoEquipo: TipoEquipo };
  cliente: { nombre: string };
  resumen: {
    vencido: number;
    cuotasVencidas: number;
    proximaCuota: { numero: number; fecha: string; valor: number } | null;
    saldoTotal: number;
    cuotasPendientes: number;
  };
  rango: { minimo: number; maximo: number };
  ordenPendiente: { referencia: string; expiraEn: string } | null;
}

export type EstadoOrden = 'CREADA' | 'PENDIENTE' | 'APLICADA' | 'EXPIRADA' | 'FALLIDA' | 'ANULADA';

export interface Orden {
  referencia: string;
  estado: EstadoOrden;
  monto: number;
  expiraEn: string | null;
  numericCode: string | null;
  codigoExpiraEn: string | null;
  deeplink: string | null;
  qr: string | null;
  aplicadaEn: string | null;
  candado: { accion: 'ACTIVAR' | 'INACTIVAR'; expiraEn: string | null } | null;
  creditoPagado: boolean;
  deunaTransactionId: string | null;
  /** transferNumber de DEUNA del pago aplicado. */
  numeroTransferencia: string | null;
  detalleError: string | null;
}

export type ResultadoVerificacion =
  | 'APLICADA'
  | 'YA_APLICADA'
  | 'PENDIENTE'
  | 'EXPIRADA'
  | 'RECHAZADA'
  | 'NO_EXISTE'
  | 'SIN_TRANSACCION'
  | 'ESPERA'
  | 'ERROR_DEUNA';

export interface OrdenVerificada extends Orden {
  verificacion: { resultado: ResultadoVerificacion; motivo?: string };
}

/** Error normalizado de la API (o de la red). */
export interface ErrorApi {
  status: number;
  codigo: string;
  mensaje: string;
  detalle?: unknown;
}
