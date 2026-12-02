/** Acceso a datos de operaciones (registro off-chain de cada transacción enviada). */
import { consultar } from '../db/pool.js';

const COLUMNAS = `o.id, o.tipo, o.funcion_chaincode, o.canal, o.chaincode, o.eleccion_id, o.usuario_id,
  u.usuario AS usuario, o.identidad_fabric, o.msp_id, o.solicitud, o.estado, o.tx_id, o.bloque,
  o.codigo_validacion, o.endosantes, o.resultado, o.codigo_error, o.mensaje_error, o.duracion_ms,
  o.creado_en, o.actualizado_en`;

export async function crear({ tipo, funcion, canal, chaincode, eleccionId, usuarioId, identidad, mspId, solicitud }) {
  const { rows } = await consultar(
    `INSERT INTO operaciones (tipo, funcion_chaincode, canal, chaincode, eleccion_id, usuario_id, identidad_fabric, msp_id, solicitud, estado)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'RECIBIDA') RETURNING id`,
    [tipo, funcion, canal, chaincode, eleccionId ?? null, usuarioId ?? null, identidad, mspId, solicitud ?? {}],
  );
  const id = rows[0].id;
  await registrarEvento(id, 'RECIBIDA', 'La aplicación registró la operación en PostgreSQL antes de enviarla a Fabric.');
  return id;
}

export async function registrarEvento(operacionId, etapa, detalle) {
  await consultar('INSERT INTO operacion_eventos (operacion_id, etapa, detalle) VALUES ($1, $2, $3)', [
    operacionId,
    etapa,
    detalle ?? null,
  ]);
}

/** Avanza la operación a una etapa intermedia o final y deja el evento correspondiente. */
export async function actualizarEtapa(operacionId, etapa, datos = {}) {
  await consultar(
    `UPDATE operaciones SET
       estado = $2,
       tx_id = COALESCE($3, tx_id),
       endosantes = COALESCE($4, endosantes),
       bloque = COALESCE($5, bloque),
       codigo_validacion = COALESCE($6, codigo_validacion),
       resultado = COALESCE($7, resultado),
       codigo_error = COALESCE($8, codigo_error),
       mensaje_error = COALESCE($9, mensaje_error),
       duracion_ms = COALESCE($10, duracion_ms),
       actualizado_en = now()
     WHERE id = $1`,
    [
      operacionId,
      etapa,
      datos.txId ?? null,
      datos.endosantes ?? null,
      datos.bloque ?? null,
      datos.codigoValidacion ?? null,
      datos.resultado === undefined ? null : JSON.stringify(datos.resultado),
      datos.codigoError ?? null,
      datos.mensajeError ?? null,
      datos.duracionMs ?? null,
    ],
  );
  await registrarEvento(operacionId, etapa, datos.detalle);
}

export async function obtener(id) {
  const { rows } = await consultar(`SELECT ${COLUMNAS} FROM operaciones o LEFT JOIN usuarios u ON u.id = o.usuario_id WHERE o.id = $1`, [id]);
  if (rows.length === 0) return null;
  const { rows: eventos } = await consultar(
    'SELECT etapa, detalle, ocurrido_en FROM operacion_eventos WHERE operacion_id = $1 ORDER BY id',
    [id],
  );
  return { ...rows[0], eventos };
}

export async function listar({ estado, tipo, eleccionId, limite = 50, desplazamiento = 0 }) {
  const filtros = [];
  const params = [];
  if (estado) {
    params.push(estado);
    filtros.push(`o.estado = $${params.length}`);
  }
  if (tipo) {
    params.push(tipo);
    filtros.push(`o.tipo = $${params.length}`);
  }
  if (eleccionId) {
    params.push(eleccionId);
    filtros.push(`o.eleccion_id = $${params.length}`);
  }
  const where = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  params.push(limite, desplazamiento);
  const { rows } = await consultar(
    `SELECT ${COLUMNAS}, count(*) OVER () AS total FROM operaciones o LEFT JOIN usuarios u ON u.id = o.usuario_id
     ${where} ORDER BY o.creado_en DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { total: rows[0] ? Number(rows[0].total) : 0, operaciones: rows.map(({ total, ...r }) => r) };
}

export async function resumen() {
  const { rows } = await consultar(
    `SELECT estado, count(*)::int AS cantidad FROM operaciones GROUP BY estado ORDER BY estado`,
  );
  return rows;
}
