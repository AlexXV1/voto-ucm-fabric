/** Errores con estado HTTP que el manejador central convierte en respuestas JSON. */
export class ErrorHttp extends Error {
  constructor(estadoHttp, codigo, mensaje, extra = {}) {
    super(mensaje);
    this.name = 'ErrorHttp';
    this.estadoHttp = estadoHttp;
    this.codigo = codigo;
    this.extra = extra;
  }
}

export const noEncontrado = (mensaje) => new ErrorHttp(404, 'NO_ENCONTRADO', mensaje);
export const noAutenticado = (mensaje = 'Debe iniciar sesión') => new ErrorHttp(401, 'NO_AUTENTICADO', mensaje);
export const solicitudInvalida = (mensaje, detalles) => new ErrorHttp(400, 'SOLICITUD_INVALIDA', mensaje, { detalles });
