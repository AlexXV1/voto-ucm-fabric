/** Manejador central de errores: toda respuesta de error tiene la forma { error: {...}, operacion? }. */
import { ErrorFabric, estadoHttpPara } from '../fabric/errores.js';
import { ErrorOperacion } from '../servicios/operacionesServicio.js';
import { ErrorHttp } from '../utilidades/errores.js';

// eslint-disable-next-line no-unused-vars
export function manejoErrores(err, req, res, _next) {
  if (err instanceof ErrorOperacion) {
    return res.status(err.estadoHttp).json({
      error: { codigo: err.codigo, mensaje: err.message, etapa: err.etapa, tipo: err.tipo },
      operacion: err.operacion,
    });
  }
  if (err instanceof ErrorFabric) {
    return res.status(estadoHttpPara(err.tipo, err.codigo)).json({
      error: { codigo: err.codigo, mensaje: err.message, etapa: err.etapa, tipo: err.tipo },
    });
  }
  if (err instanceof ErrorHttp) {
    return res.status(err.estadoHttp).json({ error: { codigo: err.codigo, mensaje: err.message, ...err.extra } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo de la solicitud no es JSON válido.' } });
  }
  req.log?.error({ err }, 'Error no controlado');
  return res.status(500).json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'Error interno del servidor.' } });
}
