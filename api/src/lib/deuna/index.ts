import { config } from '../../config';
import { ClienteDeunaHttp } from './http';
import { ClienteDeunaMock } from './mock';
import type { ClienteDeuna } from './tipos';

let cliente: ClienteDeuna | undefined;

/** Cliente según DEUNA_MODE: 'mock' (simulado) o 'sandbox' (API real de pruebas de DEUNA). */
export function clienteDeuna(): ClienteDeuna {
  cliente ??= config().DEUNA_MODE === 'mock' ? new ClienteDeunaMock() : new ClienteDeunaHttp();
  return cliente;
}

export * from './tipos';
