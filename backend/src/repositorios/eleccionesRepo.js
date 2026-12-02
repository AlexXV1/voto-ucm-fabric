/** Metadatos off-chain de las elecciones confirmadas en el ledger. */
import { consultar } from '../db/pool.js';

export async function guardar(e) {
  await consultar(
    `INSERT INTO elecciones (id, titulo, descripcion, fecha_inicio, fecha_termino, metadatos, metadatos_hash, tx_creacion, bloque_creacion, creada_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (id) DO NOTHING`,
    [e.id, e.titulo, e.descripcion, e.fechaInicio, e.fechaTermino, e.metadatos, e.metadatosHash, e.txId, e.bloque, e.creadaPor],
  );
}

export async function obtener(id) {
  const { rows } = await consultar('SELECT * FROM elecciones WHERE id = $1', [id]);
  return rows[0] ?? null;
}

export async function listarPorIds(ids) {
  if (ids.length === 0) return [];
  const { rows } = await consultar('SELECT * FROM elecciones WHERE id = ANY($1)', [ids]);
  return rows;
}

export async function sumarPadron(id, cantidad) {
  await consultar('UPDATE elecciones SET padron_registrado = padron_registrado + $2 WHERE id = $1', [id, cantidad]);
}
