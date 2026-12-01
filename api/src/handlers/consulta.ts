import { z } from 'zod';
import { hoyEcuador, sqlAIso } from '../domain/fechas';
import { calcularResumen } from '../domain/resumen';
import { fila, obtenerPool } from '../lib/db';
import { HttpError, json, leerJson, manejar, validar } from '../lib/http';
import { buscarCreditoActivo, cargarCuotas } from '../servicios/creditos';
import { cedula } from './esquemas';

const cuerpo = z.object({ cedula });

/**
 * POST /consulta { cedula }
 * Resumen de deuda del crédito activo de la cédula (cada cliente tiene como máximo uno).
 * El IMEI/serial no se devuelve: el portal solo muestra el nombre del equipo.
 */
export const handler = manejar(
  'consulta',
  async (event, ctx) => {
    const datos = validar(cuerpo, leerJson(event));
    ctx.referencia = datos.cedula;
    const pool = obtenerPool();

    const credito = await buscarCreditoActivo(pool, datos.cedula);
    const resumen = credito && calcularResumen(await cargarCuotas(pool, credito.id), hoyEcuador());
    if (!credito || !resumen?.rango) {
      throw new HttpError(404, 'CREDITO_NO_ENCONTRADO', 'No encontramos un crédito activo con esa cédula.');
    }

    // Si hay una orden viva sin vencer, el portal puede retomarla en vez de crear otra.
    const pendiente = await fila<{ internal_ref: string; monto: string; expira_en: string }>(
      pool,
      `SELECT internal_ref, monto, expira_en FROM celuya.deuna_orden
        WHERE credito_id = ? AND estado = 'PENDIENTE' AND expira_en > NOW()`,
      [credito.id],
    );

    const { rango, ...deuda } = resumen;
    return json(200, {
      credito: { id: credito.id, equipo: credito.equipo, tipoEquipo: credito.tipoEquipo },
      cliente: { nombre: credito.nombreCliente },
      resumen: deuda,
      rango,
      ordenPendiente: pendiente
        ? { referencia: pendiente.internal_ref, expiraEn: sqlAIso(pendiente.expira_en) }
        : null,
    });
  },
  { bitacora: true },
);
