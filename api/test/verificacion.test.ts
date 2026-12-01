import { describe, expect, it } from 'vitest';
import type { InfoPagoResponse } from '../src/lib/deuna/tipos';
import { verificarAprobacion } from '../src/servicios/confirmacion';
import type { FilaOrden } from '../src/servicios/repositorio-ordenes';
import { sanear } from '../src/lib/bitacora';

const orden = { internal_ref: 'DN1043C2', monto: '44.74', deuna_transaction_id: 'uuid-1' } as FilaOrden;
const info = (cambios: Partial<InfoPagoResponse> = {}): InfoPagoResponse => ({
  status: 'APPROVED', internalTransactionReference: 'DN1043C2', amount: 44.74, transactionId: 'uuid-1',
  transferNumber: '1', date: '', branchId: '', posId: '', currency: 'USD', description: '',
  ordererName: '', ordererIdentification: '', ...cambios,
});

describe('verificarAprobacion', () => {
  it('acepta un APPROVED que coincide en transacción, referencia, moneda y monto', () => {
    expect(verificarAprobacion(orden, info())).toBeNull();
  });
  it('acepta amount como texto, como lo envía el sandbox en /payment/info', () => {
    expect(verificarAprobacion(orden, info({ amount: '44.74' }))).toBeNull();
    expect(verificarAprobacion({ ...orden, monto: '2.00' } as FilaOrden, info({ amount: '2' }))).toBeNull();
    expect(verificarAprobacion(orden, info({ amount: '44.7' }))).toMatch(/MONTO_NO_COINCIDE/);
  });

  it('rechaza cualquier diferencia', () => {
    expect(verificarAprobacion(orden, info({ amount: 44.73 }))).toMatch(/MONTO_NO_COINCIDE/);
    expect(verificarAprobacion(orden, info({ transactionId: 'otro' }))).toBe('TRANSACCION_NO_COINCIDE');
    expect(verificarAprobacion(orden, info({ internalTransactionReference: 'DN1043C1' }))).toBe('REFERENCIA_NO_COINCIDE');
    expect(verificarAprobacion(orden, info({ currency: 'EUR' }))).toBe('MONEDA_EUR');
    expect(verificarAprobacion(orden, info({ amount: 44.745 }))).toMatch(/MONTO_INVALIDO/);
  });
});

describe('sanear (bitácora)', () => {
  it('oculta secretos y recorta el QR', () => {
    expect(sanear({ 'x-api-secret': 's', apiKey: 'k', token: 't', qr: 'data:'.padEnd(100, 'x'), anidado: { password: 'p', ok: 1 } }))
      .toEqual({ 'x-api-secret': '[oculto]', apiKey: '[oculto]', token: '[oculto]', qr: '[qr: 100 caracteres]', anidado: { password: '[oculto]', ok: 1 } });
  });
});
