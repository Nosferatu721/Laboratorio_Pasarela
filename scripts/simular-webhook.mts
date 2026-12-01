/**
 * Simula a DEUNA enviando el webhook de pago exitoso.
 *
 *   cd api && npm run simular -- <referencia> [opciones]
 *
 * Con DEUNA_MODE=mock, primero "paga" en el DEUNA simulado (POST /mock/deuna/pagar)
 * y luego envía el webhook con el header de autenticación.
 *
 * Opciones:
 *   --monto <centavos>     DEUNA aprueba otro monto (prueba de monto que no cuadra)
 *   --no-pagar             envía el webhook SIN pagar (/payment/info dirá PENDING)
 *   --repetir <n>          envía el mismo webhook n veces (prueba de idempotencia)
 *   --token-malo           usa un token incorrecto (debe responder 401)
 *   --transaccion <uuid>   arma el payload a mano, sin el mock (para DEUNA_MODE=sandbox);
 *                          requiere --monto
 *   --api <url>            por defecto http://localhost:3100
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

process.loadEnvFile(resolve(import.meta.dirname, '../.env'));

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    monto: { type: 'string' },
    'no-pagar': { type: 'boolean', default: false },
    repetir: { type: 'string', default: '1' },
    'token-malo': { type: 'boolean', default: false },
    transaccion: { type: 'string' },
    api: { type: 'string', default: 'http://localhost:3100' },
  },
});

const referencia = positionals[0];
if (!referencia) {
  console.error('Uso: npm run simular -- <referencia> [--monto 2237] [--no-pagar] [--repetir 2] [--token-malo]');
  process.exit(1);
}
const monto = values.monto === undefined ? undefined : Number(values.monto);
if (monto !== undefined && !Number.isInteger(monto)) {
  console.error('--monto va en centavos enteros (2237 = $22,37)');
  process.exit(1);
}

async function post(ruta: string, cuerpo: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${values.api}${ruta}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(cuerpo),
  });
  return { status: res.status, cuerpo: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}

let webhook: Record<string, unknown>;
if (values.transaccion) {
  if (monto === undefined) throw new Error('--transaccion requiere --monto');
  webhook = {
    status: 'SUCCESS',
    amount: monto / 100,
    idTransaction: values.transaccion,
    internalTransactionReference: referencia,
    transferNumber: '000000000',
    date: new Date().toLocaleString('en-US', { timeZone: 'America/Guayaquil' }),
    currency: 'USD',
  };
} else {
  const r = await post('/mock/deuna/pagar', { referencia, monto, soloPayload: values['no-pagar'] });
  if (r.status !== 200 || !r.cuerpo?.webhook) {
    console.error(`/mock/deuna/pagar respondió ${r.status}:`, JSON.stringify(r.cuerpo));
    process.exit(1);
  }
  webhook = r.cuerpo.webhook as Record<string, unknown>;
  console.log(values['no-pagar'] ? '· Mock: payload armado SIN pagar' : `· Mock: transacción aprobada por ${webhook.amount} USD`);
}

const header = process.env.WEBHOOK_HEADER ?? 'x-celya-webhook';
const token = values['token-malo'] ? 'token-incorrecto' : (process.env.WEBHOOK_TOKEN ?? '');

for (let i = 1; i <= Number(values.repetir); i++) {
  const r = await post('/webhook/deuna', webhook, { [header]: token });
  console.log(`· Webhook #${i} -> HTTP ${r.status}`, JSON.stringify(r.cuerpo));
}
