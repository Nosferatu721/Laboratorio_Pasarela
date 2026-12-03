import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { construirOpenApi } from '../src/docs/openapi';

type Operacion = { requestBody?: { content: Record<string, { schema: Record<string, unknown> }> }; responses: Record<string, unknown> };
const doc = construirOpenApi('x-celya-webhook') as {
  openapi: string;
  paths: Record<string, Record<string, Operacion>>;
  components: { schemas: Record<string, unknown> };
};

/** Rutas declaradas en serverless.yml (sin las de la documentación). */
function rutasServerless(): string[] {
  const yml = readFileSync(new URL('../serverless.yml', import.meta.url), 'utf8');
  return [...yml.matchAll(/httpApi:\s*\{\s*method:\s*(\w+),\s*path:\s*(?:'([^']+)'|([^\s}]+))/g)]
    .map(([, metodo, conComillas, sinComillas]) => `${metodo!.toLowerCase()} ${conComillas ?? sinComillas}`)
    .filter((r) => !r.endsWith(' /docs') && !r.endsWith(' /openapi.json'))
    .sort();
}

describe('contrato OpenAPI', () => {
  it('es OpenAPI 3.1 y documenta todas las rutas de serverless.yml', () => {
    expect(doc.openapi).toBe('3.1.0');
    const documentadas = Object.entries(doc.paths)
      .flatMap(([ruta, ops]) => Object.keys(ops).map((m) => `${m} ${ruta}`))
      .sort();
    expect(documentadas).toEqual(rutasServerless());
  });

  it('toma los cuerpos de los esquemas de Zod de los handlers', () => {
    const consulta = doc.paths['/consulta']!.post!.requestBody!.content['application/json']!.schema;
    expect(consulta).toMatchObject({ type: 'object', required: ['cedula'], properties: { cedula: { pattern: '^\\d{10}$' } } });
    expect(consulta).not.toHaveProperty('$schema');
    const orden = doc.paths['/ordenes']!.post!.requestBody!.content['application/json']!.schema;
    expect(orden).toMatchObject({ required: ['cedula', 'monto'], properties: { monto: { type: 'integer' } } });
  });

  it('cada $ref apunta a un esquema existente', () => {
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/(\w+)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(doc.components.schemas).toHaveProperty(ref);
  });
});
