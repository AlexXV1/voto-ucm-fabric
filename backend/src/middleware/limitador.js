/** Limitador simple por IP (ventana fija en memoria) para inicio de sesión y votos. */
import { ErrorHttp } from '../utilidades/errores.js';

export function limitador({ maximo, ventanaMs }) {
  const contadores = new Map();
  return (req, _res, next) => {
    const ahora = Date.now();
    const clave = req.ip;
    const c = contadores.get(clave);
    if (!c || ahora - c.inicio > ventanaMs) {
      contadores.set(clave, { inicio: ahora, cuenta: 1 });
      return next();
    }
    c.cuenta += 1;
    if (c.cuenta > maximo) {
      return next(new ErrorHttp(429, 'DEMASIADAS_SOLICITUDES', 'Demasiados intentos. Espere un minuto e intente nuevamente.'));
    }
    return next();
  };
}
