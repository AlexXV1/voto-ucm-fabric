/**
 * Valida body/query/params con esquemas zod y deja el resultado en req.validado.
 * (En Express 5 req.query es de solo lectura.)
 * El backend valida FORMA (tipos, presencia, largos); las reglas de negocio
 * (fechas, rangos, duplicados, permisos) las valida el chaincode.
 */
import { solicitudInvalida } from '../utilidades/errores.js';

export function validar(esquemas) {
  return (req, _res, next) => {
    req.validado = {};
    for (const parte of ['params', 'query', 'body']) {
      if (!esquemas[parte]) continue;
      const r = esquemas[parte].safeParse(req[parte] ?? {});
      if (!r.success) {
        const detalles = r.error.issues.map((i) => ({ campo: i.path.join('.') || parte, mensaje: i.message }));
        return next(solicitudInvalida(`Solicitud inválida: ${detalles.map((d) => `${d.campo} (${d.mensaje})`).join('; ')}`, detalles));
      }
      req.validado[parte] = r.data;
    }
    return next();
  };
}
