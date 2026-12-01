import { type Centavos, esEntero } from './dinero';

/** Cuota del plan de pagos, ya convertida a centavos. */
export interface Cuota {
  id: number;
  numero: number;
  /** 'YYYY-MM-DD' (hora de Ecuador). */
  fechaPago: string;
  valor: Centavos;
  interes: Centavos;
  capital: Centavos;
  abonadoInteres: Centavos;
  abonadoCapital: Centavos;
}

export const pendienteInteres = (c: Cuota): Centavos => c.interes - c.abonadoInteres;
export const pendienteCapital = (c: Cuota): Centavos => c.capital - c.abonadoCapital;
export const pendienteDe = (c: Cuota): Centavos => pendienteInteres(c) + pendienteCapital(c);

/** Cuotas con saldo, en orden de número de cuota. */
export function cuotasPendientes(cuotas: readonly Cuota[]): Cuota[] {
  return cuotas.filter((c) => pendienteDe(c) > 0).sort((a, b) => a.numero - b.numero);
}

export const sumar = (valores: readonly Centavos[]): Centavos =>
  valores.reduce((total, v) => {
    esEntero(v);
    return total + v;
  }, 0);
