import { beforeEach, describe, expect, it, vi } from 'vitest';

const base = { DB_USER: 'x', DB_PASSWORD: 'x', DEUNA_API_KEY: 'k', DEUNA_API_SECRET: 's', DEUNA_POS: '1' };

async function cargar(env: Record<string, string>) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) if (k.startsWith('DEUNA_')) delete process.env[k];
  Object.assign(process.env, base, env);
  return (await import('../src/config')).config;
}

describe('config', () => {
  beforeEach(() => vi.resetModules());

  it('por defecto usa el sandbox de DEUNA', async () => {
    const config = await cargar({ DEUNA_MODE: 'sandbox' });
    expect(config().DEUNA_API_URL).toBe('https://apis-merchant.pdn.deunalab.com/sandbox/v1');
  });

  it('se niega a apuntar a producción', async () => {
    const config = await cargar({ DEUNA_MODE: 'sandbox', DEUNA_API_URL: 'https://apis-merchant.pdn.deunalab.com/merchant/v1' });
    expect(() => config()).toThrow(/sandbox/);
  });

  it('exige credenciales y caja en modo sandbox, sin mostrar valores', async () => {
    const config = await cargar({ DEUNA_MODE: 'sandbox', DEUNA_API_SECRET: '' });
    expect(() => config()).toThrow(/DEUNA_API_SECRET/);
  });

  it('el modo viejo "qa" ya no existe', async () => {
    const config = await cargar({ DEUNA_MODE: 'qa' });
    expect(() => config()).toThrow(/DEUNA_MODE/);
  });
});
