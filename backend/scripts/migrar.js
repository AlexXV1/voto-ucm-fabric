/**
 * Aplica las migraciones SQL de db/migraciones en orden alfabético.
 * Cada archivo se aplica una sola vez (tabla "migraciones").
 * Uso: npm run db:migrar
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config/entorno.js';
import { pool } from '../src/db/pool.js';

const carpeta = path.join(config.RAIZ_BACKEND, 'db', 'migraciones');

async function main() {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS migraciones (nombre VARCHAR(120) PRIMARY KEY, aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now())',
  );
  const aplicadas = new Set((await pool.query('SELECT nombre FROM migraciones')).rows.map((r) => r.nombre));
  const archivos = fs.readdirSync(carpeta).filter((f) => f.endsWith('.sql')).sort();

  for (const archivo of archivos) {
    if (aplicadas.has(archivo)) {
      console.log(`= ${archivo} (ya aplicada)`);
      continue;
    }
    const sql = fs.readFileSync(path.join(carpeta, archivo), 'utf8');
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(sql);
      await cliente.query('INSERT INTO migraciones (nombre) VALUES ($1)', [archivo]);
      await cliente.query('COMMIT');
      console.log(`+ ${archivo} aplicada`);
    } catch (e) {
      await cliente.query('ROLLBACK');
      throw new Error(`Falló ${archivo}: ${e.message}`);
    } finally {
      cliente.release();
    }
  }
  const tablas = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  console.log('Tablas:', tablas.rows.map((r) => r.table_name).join(', '));
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
