import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/bitacora', () => ({ registrar: vi.fn(async () => undefined) }));

beforeAll(() => {
  Object.assign(process.env, {
    DB_USER: 'x',
    DB_PASSWORD: 'x',
    DEUNA_MODE: 'sandbox',
    DEUNA_API_KEY: 'clave-prueba',
    DEUNA_API_SECRET: 'secreto-prueba',
    DEUNA_POS: '462',
    DEUNA_TIMEOUT_MS: '1000',
  });
});

afterEach(() => vi.unstubAllGlobals());

const { ClienteDeunaHttp, mensajeErrorDeuna, normalizarCodigo, normalizarQr } = await import('../src/lib/deuna/http');
const { ErrorDeuna } = await import('../src/lib/deuna/tipos');
const { registrar } = await import('../src/lib/bitacora');

const respuesta = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

const solicitud = {
  pointOfSale: '462',
  qrType: 'dynamic' as const,
  amount: 22.37,
  detail: 'prueba',
  internalTransactionReference: 'DN1C1',
  format: '5' as const,
};

describe('ClienteDeunaHttp', () => {
  it('envía los headers de autenticación y el cuerpo al endpoint correcto', async () => {
    const fetchMock = vi.fn(async () => respuesta(200, { transactionId: 'uuid', status: '1', numericCode: '123456' }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await new ClienteDeunaHttp().solicitarPago(solicitud);
    expect(r.transactionId).toBe('uuid');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://apis-merchant.pdn.deunalab.com/sandbox/v1/payment/request');
    expect(init.headers).toMatchObject({ 'x-api-key': 'clave-prueba', 'x-api-secret': 'secreto-prueba' });
    expect(JSON.parse(init.body as string)).toMatchObject({ amount: 22.37, format: '5' });
  });

  it('consulta /payment/info con idTransacionReference (sic) e idType "0"', async () => {
    const fetchMock = vi.fn(async () => respuesta(200, { status: 'PENDING' }));
    vi.stubGlobal('fetch', fetchMock);
    await new ClienteDeunaHttp().consultarPago('uuid-1', 'DN1C1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://apis-merchant.pdn.deunalab.com/sandbox/v1/payment/info');
    expect(JSON.parse(init.body as string)).toEqual({ idTransacionReference: 'uuid-1', idType: '0' });
  });

  it('401 (credenciales) no es transitorio; 500 sí', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(401, { message: 'Access denied' })));
    await expect(new ClienteDeunaHttp().consultarPago('u', 'r')).rejects.toMatchObject({ transitorio: false, httpStatus: 401 });
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(500, {})));
    await expect(new ClienteDeunaHttp().consultarPago('u', 'r')).rejects.toMatchObject({ transitorio: true, httpStatus: 500 });
  });

  it('red caída o timeout es transitorio', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }));
    const error = await new ClienteDeunaHttp().consultarPago('u', 'r').catch((e) => e);
    expect(error).toBeInstanceOf(ErrorDeuna);
    expect(error.transitorio).toBe(true);
  });

  it('status distinto de "1" en /payment/request es un error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, { transactionId: '', status: '0' })));
    await expect(new ClienteDeunaHttp().solicitarPago(solicitud)).rejects.toBeInstanceOf(ErrorDeuna);
  });

  it('registra cada llamada en la bitácora (sin pasar los headers)', async () => {
    vi.mocked(registrar).mockClear();
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, { status: 'PENDING' })));
    await new ClienteDeunaHttp().consultarPago('u', 'DN1C1');
    expect(registrar).toHaveBeenCalledWith(expect.objectContaining({ direccion: 'SALIDA', referencia: 'DN1C1', httpStatus: 200 }));
    expect(JSON.stringify(vi.mocked(registrar).mock.calls)).not.toContain('secreto-prueba');
  });
});

describe('respuestas reales de DEUNA (ejemplos de la documentación)', () => {
  it('extrae el motivo de los errores anidados', () => {
    expect(mensajeErrorDeuna({
      statusCode: 400,
      message: { response: { message: ['When format is "3", "4" or "5", qrType must be "DYNAMIC".'], error: 'Bad Request', statusCode: 400 }, status: 400, message: 'Bad Request Exception', name: 'BadRequestException' },
    })).toBe('When format is "3", "4" or "5", qrType must be "DYNAMIC".');
    expect(mensajeErrorDeuna({
      statusCode: 400,
      message: { response: { message: 'Bad Request Exception', statusCode: 400, errors: [{ code: 2008, source: 'ALIAS MANAGEMENT', reason: 'Invalid point of sale number', details: 'Bad Request' }] }, status: 400, message: 'Bad Request Exception', name: 'HttpException' },
    })).toBe('Invalid point of sale number');
    expect(mensajeErrorDeuna({ message: 'Access denied due to invalid subscription key.' })).toBe('Access denied due to invalid subscription key.');
    expect(mensajeErrorDeuna(null)).toBeNull();
  });

  it('el 400 de DEUNA llega al mensaje del error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(400, { statusCode: 400, message: { response: { errors: [{ reason: 'Invalid point of sale number' }] } } })));
    await expect(new ClienteDeunaHttp().solicitarPago(solicitud)).rejects.toThrow(/Invalid point of sale number/);
  });

  it('numericCode numérico conserva los ceros a la izquierda', () => {
    expect(normalizarCodigo(78717)).toBe('078717');
    expect(normalizarCodigo('178717')).toBe('178717');
    expect(normalizarCodigo(undefined)).toBeUndefined();
  });

  it('el QR siempre sale como data URI', () => {
    expect(normalizarQr('data:image/png;base64,iVBOR')).toBe('data:image/png;base64,iVBOR');
    expect(normalizarQr('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(normalizarQr(Buffer.from('<svg></svg>').toString('base64'))).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(normalizarQr('iVBORw0KGgoAAAANSUhEUg')).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg');
    expect(normalizarQr('')).toBeUndefined();
  });

  it('solicitarPago devuelve el código y el QR normalizados', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, { transactionId: 'uuid', status: '1', numericCode: 12345, qr: 'iVBORw0KGgo' })));
    const r = await new ClienteDeunaHttp().solicitarPago(solicitud);
    expect(r.numericCode).toBe('012345');
    expect(r.qr).toBe('data:image/png;base64,iVBORw0KGgo');
  });
});
