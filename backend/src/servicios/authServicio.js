/** Inicio de sesión de operadores (comité y observadores) con JWT. */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/entorno.js';
import { IDENTIDADES } from '../fabric/directorio.js';
import * as personasRepo from '../repositorios/personasRepo.js';
import { ErrorHttp } from '../utilidades/errores.js';

const HASH_RELLENO = bcrypt.hashSync('relleno-no-valido', 10);

export function describirUsuario(u) {
  const id = IDENTIDADES[u.identidad];
  return { ...u, mspId: id?.mspId ?? null, identidadDescripcion: id?.descripcion ?? null };
}

export async function ingresar(usuario, clave) {
  const u = await personasRepo.usuarioPorNombre(usuario);
  const ok = await bcrypt.compare(clave, u?.clave_hash ?? HASH_RELLENO);
  if (!u || !u.activo || !ok) throw new ErrorHttp(401, 'CREDENCIALES_INVALIDAS', 'Usuario o clave incorrectos.');
  const datos = { id: u.id, usuario: u.usuario, nombre: u.nombre, rolApp: u.rol_app, identidad: u.identidad_fabric };
  const token = jwt.sign(datos, config.JWT_SECRETO, { expiresIn: '8h', subject: String(u.id) });
  return { token, usuario: describirUsuario(datos) };
}

export function verificarToken(token) {
  const { id, usuario, nombre, rolApp, identidad } = jwt.verify(token, config.JWT_SECRETO);
  return describirUsuario({ id, usuario, nombre, rolApp, identidad });
}
