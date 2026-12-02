/** Estudiantes (padrón bruto) y usuarios operadores. Datos personales: solo off-chain. */
import { consultar } from '../db/pool.js';

export async function estudiantePorRut(rut) {
  const { rows } = await consultar(
    'SELECT id, rut, nombre, correo, clave_hash, habilitado, cuenta_activada_en FROM estudiantes WHERE rut = $1',
    [rut],
  );
  return rows[0] ?? null;
}

export async function rutsHabilitados() {
  const { rows } = await consultar('SELECT rut FROM estudiantes WHERE habilitado ORDER BY id');
  return rows.map((r) => r.rut);
}

export async function resumenPadron() {
  const { rows } = await consultar(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE habilitado)::int AS habilitados,
            count(*) FILTER (WHERE cuenta_activada_en IS NOT NULL)::int AS con_cuenta FROM estudiantes`,
  );
  return rows[0];
}

export async function usuarioPorNombre(usuario) {
  const { rows } = await consultar(
    'SELECT id, usuario, nombre, clave_hash, rol_app, identidad_fabric, activo FROM usuarios WHERE usuario = $1',
    [usuario],
  );
  return rows[0] ?? null;
}
