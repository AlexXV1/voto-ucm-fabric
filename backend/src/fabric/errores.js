/**
 * Clasificación de los errores del Fabric Gateway.
 *
 *  - NEGOCIO      : el chaincode rechazó la propuesta al simularla → mensaje "[CODIGO] …"
 *  - VALIDACION   : la transacción entró a un bloque pero los peers la marcaron inválida
 *  - COMUNICACION : la red no respondió (peer caído, plazo agotado)
 *  - FABRIC       : cualquier otro error de la plataforma
 */
import { status as EstadoGrpc } from '@grpc/grpc-js';

const RE_CODIGO = /\[([A-Z_]+)\]\s*([\s\S]*)/;

/** Error de Fabric con la etapa en la que ocurrió y los datos ya conocidos de la transacción. */
export class ErrorFabric extends Error {
  constructor(clasificacion, etapa, datos = {}) {
    super(clasificacion.mensaje);
    this.name = 'ErrorFabric';
    this.tipo = clasificacion.tipo;
    this.codigo = clasificacion.codigo;
    this.detalles = clasificacion.detalles ?? [];
    this.etapa = etapa;
    this.datos = datos;
  }
}

/** Extrae el mensaje del chaincode desde "chaincode response 500, [CODIGO] mensaje". */
function mensajeNegocio(textos) {
  for (const t of textos) {
    const m = RE_CODIGO.exec(t);
    if (m) return { codigo: m[1], mensaje: m[2].trim() };
  }
  return null;
}

export function clasificarError(error) {
  const detalles = (error?.details ?? []).map((d) => ({ peer: d.address, mspId: d.mspId, mensaje: d.message }));
  const textos = [...detalles.map((d) => d.mensaje), error?.message].filter(Boolean);

  const negocio = mensajeNegocio(textos);
  if (negocio) return { tipo: 'NEGOCIO', ...negocio, detalles };

  if (error?.code === EstadoGrpc.UNAVAILABLE) {
    return { tipo: 'COMUNICACION', codigo: 'RED_NO_DISPONIBLE', mensaje: 'No se pudo contactar al peer de Fabric (UNAVAILABLE).', detalles };
  }
  if (error?.code === EstadoGrpc.DEADLINE_EXCEEDED) {
    return { tipo: 'COMUNICACION', codigo: 'TIEMPO_AGOTADO', mensaje: 'La red Fabric no respondió dentro del plazo.', detalles };
  }
  if (error?.code === 'ENOENT') {
    return { tipo: 'COMUNICACION', codigo: 'SIN_CREDENCIALES', mensaje: 'No se encontraron los certificados de la identidad Fabric. ¿Se levantó la red?', detalles };
  }
  return { tipo: 'FABRIC', codigo: 'ERROR_FABRIC', mensaje: textos[0] ?? 'Error desconocido de Fabric', detalles };
}

/** Estado HTTP sugerido para cada código. */
const HTTP_POR_CODIGO = {
  ACCESO_DENEGADO: 403,
  NO_HABILITADO: 403,
  NO_ENCONTRADO: 404,
  DUPLICADO: 409,
  ESTADO_NO_PERMITIDO: 409,
  FUERA_DE_RANGO: 422,
  DATOS_INVALIDOS: 422,
  AUTENTICACION_FALLIDA: 401,
};

export function estadoHttpPara(tipo, codigo) {
  if (HTTP_POR_CODIGO[codigo]) return HTTP_POR_CODIGO[codigo];
  if (tipo === 'VALIDACION') return 409;
  if (tipo === 'COMUNICACION') return 503;
  return 502;
}
