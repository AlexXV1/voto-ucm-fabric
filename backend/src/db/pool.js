/** Pool de conexiones a PostgreSQL (off-chain). */
import pg from 'pg';
import { config } from '../config/entorno.js';

// BIGINT (número de bloque) como Number: los bloques de este prototipo caben de sobra.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export const pool = new pg.Pool({
  host: config.PGHOST,
  port: config.PGPORT,
  database: config.PGDATABASE,
  user: config.PGUSER,
  password: config.PGPASSWORD,
  max: 10,
  idleTimeoutMillis: 30000,
});

export function consultar(texto, parametros = []) {
  return pool.query(texto, parametros);
}

/** Ejecuta fn dentro de una transacción SQL (BEGIN/COMMIT/ROLLBACK). */
export async function enTransaccion(fn) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const r = await fn(cliente);
    await cliente.query('COMMIT');
    return r;
  } catch (e) {
    await cliente.query('ROLLBACK');
    throw e;
  } finally {
    cliente.release();
  }
}
