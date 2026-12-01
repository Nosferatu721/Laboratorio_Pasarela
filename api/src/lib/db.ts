import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { config } from '../config';

let pool: Pool | undefined;

/**
 * Pool a nivel de módulo: se reutiliza entre invocaciones en caliente,
 * igual que en lambda-recaudos. Las diferencias:
 *  - dateStrings: las fechas llegan como texto ('YYYY-MM-DD HH:MM:SS'),
 *    sin conversiones de zona horaria de JavaScript.
 *  - Los DECIMAL llegan como texto y se convierten con aCentavos().
 *  - Siempre con placeholders `?`, nunca interpolando la entrada.
 */
export function obtenerPool(): Pool {
  if (!pool) {
    const cfg = config();
    pool = mysql.createPool({
      host: cfg.DB_HOST,
      port: cfg.DB_PORT,
      user: cfg.DB_USER,
      password: cfg.DB_PASSWORD,
      connectionLimit: 3,
      waitForConnections: true,
      dateStrings: true,
      timezone: '-05:00',
      charset: 'utf8mb4',
      allowPublicKeyRetrieval: true,
    });
  }
  return pool;
}

/** Pool o conexión: las funciones de consulta aceptan cualquiera de los dos. */
export type Db = Pool | PoolConnection;

export async function filas<T>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, params);
  return rows as T[];
}

export async function fila<T>(db: Db, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await filas<T>(db, sql, params))[0];
}

export async function ejecutar(db: Db, sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [res] = await db.query<ResultSetHeader>(sql, params);
  return res;
}

/**
 * Ejecuta `fn` dentro de una transacción: COMMIT si termina bien,
 * ROLLBACK si lanza. (lambda-recaudos no usa transacciones: si falla a
 * mitad de camino, el pago queda aplicado a medias.)
 */
export async function enTransaccion<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await obtenerPool().getConnection();
  try {
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    return resultado;
  } catch (error) {
    await conn.rollback().catch(() => undefined);
    throw error;
  } finally {
    conn.release();
  }
}

export function esDuplicado(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'ER_DUP_ENTRY';
}
