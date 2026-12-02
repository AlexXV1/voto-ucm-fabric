/**
 * Exige un operador autenticado (JWT "Bearer").
 * Nota de diseño: el backend solo AUTENTICA; la AUTORIZACIÓN de las funciones
 * restringidas (p. ej. CrearEleccion) la decide el chaincode con el rol del
 * certificado. Así el rechazo por permisos ocurre y queda registrado en la red.
 */
import { verificarToken } from '../servicios/authServicio.js';
import { noAutenticado } from '../utilidades/errores.js';

export function requiereOperador(req, _res, next) {
  const [esquema, token] = (req.headers.authorization ?? '').split(' ');
  if (esquema !== 'Bearer' || !token) return next(noAutenticado());
  try {
    req.usuario = verificarToken(token);
    return next();
  } catch {
    return next(noAutenticado('La sesión expiró o no es válida. Inicie sesión nuevamente.'));
  }
}
