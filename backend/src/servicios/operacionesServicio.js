/**
 * Orquesta una operación de escritura de punta a punta:
 *   1. registra la operación en PostgreSQL (RECIBIDA)          ← "la app registra la transacción"
 *   2. la envía a Fabric con el Gateway, guardando cada etapa  ← propuesta, endoso, orden, commit
 *   3. registra el resultado final (CONFIRMADA o el rechazo con su código y mensaje)
 */
import { config } from '../config/entorno.js';
import { obtenerIdentidad } from '../fabric/directorio.js';
import { ErrorFabric, estadoHttpPara } from '../fabric/errores.js';
import { enviar } from '../fabric/transacciones.js';
import * as repo from '../repositorios/operacionesRepo.js';

/** Error de una operación ya registrada: lleva la operación para devolverla al cliente. */
export class ErrorOperacion extends Error {
  constructor(operacion, { estadoHttp, codigo, mensaje, etapa, tipo }) {
    super(mensaje);
    this.name = 'ErrorOperacion';
    this.operacion = operacion;
    this.estadoHttp = estadoHttp;
    this.codigo = codigo;
    this.etapa = etapa;
    this.tipo = tipo;
  }
}

function estadoFinalPara(error) {
  if (error.tipo === 'VALIDACION') return 'INVALIDADA_EN_COMMIT';
  if (error.tipo === 'COMUNICACION') return 'ERROR_COMUNICACION';
  if (error.etapa === 'ENDOSO') return 'RECHAZADA_ENDOSO';
  return 'ERROR_COMUNICACION';
}

function detalleRechazo(estado, error) {
  const peers = error.detalles?.map((d) => `${d.peer} (${d.mspId})`).filter(Boolean) ?? [];
  switch (estado) {
    case 'RECHAZADA_ENDOSO':
      return `El chaincode rechazó la propuesta al simularla${peers.length ? ` en ${peers.join(', ')}` : ''}: [${error.codigo}] ${error.message} No hubo endoso: la transacción no llegó al orderer ni a un bloque.`;
    case 'INVALIDADA_EN_COMMIT':
      return error.message;
    default:
      return `Falla de comunicación en la etapa ${error.etapa}: ${error.message}`;
  }
}

/**
 * @param {object} p
 * @param {'CREAR_ELECCION'|'REGISTRAR_PADRON'|'EMITIR_VOTO'} p.tipo
 * @param {string} p.funcion   función del chaincode
 * @param {string[]} p.args
 * @param {string} p.identidad identidad Fabric que firma
 * @param {string} [p.eleccionId]
 * @param {number|null} [p.usuarioId]  NULL en votos (secreto del sufragio)
 * @param {object} p.solicitud datos a registrar (sin datos personales)
 */
export async function ejecutar({ tipo, funcion, args, identidad, eleccionId, usuarioId = null, solicitud }) {
  const id = obtenerIdentidad(identidad);
  const inicio = Date.now();
  const opId = await repo.crear({
    tipo,
    funcion,
    canal: config.FABRIC_CANAL,
    chaincode: config.FABRIC_CHAINCODE,
    eleccionId,
    usuarioId,
    identidad: id.nombre,
    mspId: id.mspId,
    solicitud,
  });

  try {
    const r = await enviar({
      identidad,
      funcion,
      args,
      alEtapa: (etapa, datos) =>
        repo.actualizarEtapa(opId, etapa, etapa === 'CONFIRMADA' ? { ...datos, duracionMs: Date.now() - inicio } : datos),
    });
    return { operacion: await repo.obtener(opId), resultado: r.resultado };
  } catch (e) {
    const duracionMs = Date.now() - inicio;
    if (!(e instanceof ErrorFabric)) {
      await repo
        .actualizarEtapa(opId, 'ERROR_COMUNICACION', { codigoError: 'ERROR_INTERNO', mensajeError: e.message, duracionMs })
        .catch(() => {});
      throw e;
    }
    const estado = estadoFinalPara(e);
    await repo.actualizarEtapa(opId, estado, {
      txId: e.datos.txId,
      bloque: e.datos.bloque,
      codigoValidacion: e.datos.codigoValidacion,
      endosantes: e.datos.endosantes?.map((x) => x.mspId),
      codigoError: e.codigo,
      mensajeError: e.message,
      duracionMs,
      detalle: detalleRechazo(estado, e),
    });
    throw new ErrorOperacion(await repo.obtener(opId), {
      estadoHttp: estadoHttpPara(e.tipo, e.codigo),
      codigo: e.codigo,
      mensaje: e.message,
      etapa: e.etapa,
      tipo: e.tipo,
    });
  }
}

/** Registra una solicitud rechazada por el backend que nunca se envió a Fabric. */
export async function registrarRechazoAplicacion({ tipo, funcion, identidad, eleccionId, solicitud, codigo, mensaje }) {
  const id = obtenerIdentidad(identidad);
  const opId = await repo.crear({
    tipo,
    funcion,
    canal: config.FABRIC_CANAL,
    chaincode: config.FABRIC_CHAINCODE,
    eleccionId,
    identidad: id.nombre,
    mspId: id.mspId,
    solicitud,
  });
  await repo.actualizarEtapa(opId, 'RECHAZADA_APLICACION', {
    codigoError: codigo,
    mensajeError: mensaje,
    duracionMs: 0,
    detalle: `Rechazada por el backend antes de llegar a Fabric: ${mensaje}`,
  });
  return repo.obtener(opId);
}

export const listar = (filtros) => repo.listar(filtros);
export const obtener = (id) => repo.obtener(id);
export const resumen = () => repo.resumen();
