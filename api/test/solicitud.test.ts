import { describe, expect, it } from 'vitest';
import { validarComoSandbox } from '../src/lib/deuna/mock';
import { armarSolicitudPago } from '../src/lib/deuna/solicitud';

const orden = { referencia: 'DN1043C1TABC', creditoId: 1043, monto: 2237 };

describe('armarSolicitudPago', () => {
  it('format 4 recorta expiredTime a 3 min y no envía qrFormat ni callbackUrl', () => {
    const s = armarSolicitudPago({ pointOfSale: '462', format: '4', qrFormat: '', expiredMin: 10 }, orden);
    expect(s).toEqual({
      pointOfSale: '462',
      qrType: 'dynamic',
      amount: 22.37,
      detail: 'Celya credito 1043',
      internalTransactionReference: 'DN1043C1TABC',
      format: '4',
      expiredTime: 3,
    });
    expect(validarComoSandbox(s)).toEqual([]);
  });

  it('format 2 (QR + enlace) conserva los minutos configurados', () => {
    const s = armarSolicitudPago({ pointOfSale: '462', format: '2', qrFormat: '', expiredMin: 10 }, orden);
    expect(s.expiredTime).toBe(10);
    expect(validarComoSandbox(s)).toEqual([]);
  });

  it('con expiredMin menor a 3 no lo sube', () => {
    expect(armarSolicitudPago({ pointOfSale: '1', format: '3', qrFormat: '', expiredMin: 2 }, orden).expiredTime).toBe(2);
  });

  it('solo incluye qrFormat si se configura', () => {
    const s = armarSolicitudPago({ pointOfSale: '1', format: '2', qrFormat: 'svgQr300x300_bw', expiredMin: 5 }, orden);
    expect(s.qrFormat).toBe('svgQr300x300_bw');
  });
});

describe('validarComoSandbox (respuesta real del sandbox, 2026-11-30)', () => {
  it('reproduce los tres errores observados', () => {
    const errores = validarComoSandbox({
      pointOfSale: '1', qrType: 'dynamic', amount: 0.01, detail: 'x', internalTransactionReference: 'r',
      format: '4', expiredTime: 10, qrFormat: 'svgQr300x300_color', callbackUrl: 'https://ejemplo.test',
    });
    expect(errores).toEqual([
      'property qrFormat should not exist',
      'property callbackUrl should not exist',
      'Expired time must not exceed 3 minutes when format is "3" or "4" and qrType is "DYNAMIC".',
    ]);
  });
});
