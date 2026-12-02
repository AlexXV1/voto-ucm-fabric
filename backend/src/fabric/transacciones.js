/**
 * Envío y consulta de transacciones con el Fabric Gateway.
 *
 * enviar() usa la API por etapas del Gateway para NO confundir "endosada" con
 * "confirmada" (execute → order → validate):
 *
 *   newProposal()  → PROPUESTA_CREADA      txId asignado, propuesta firmada por la identidad
 *   endorse()      → ENDOSADA              los peers que exige la política simularon y firmaron
 *   submit()       → ENVIADA_ORDENAMIENTO  la transacción endosada llegó al servicio Raft
 *   getStatus()    → CONFIRMADA            el peer validó el bloque (endosos + MVCC) y la marcó VALID
 *                    o INVALIDADA          si quedó en el bloque con otro código de validación
 */
import { obtenerContrato, obtenerRed } from './conexiones.js';
import { ErrorFabric, clasificarError } from './errores.js';
import {
  decodificarBloque,
  decodificarInfoCadena,
  decodificarTransaccionProcesada,
  endosantesDeTransaccion,
  nombreCodigoValidacion,
} from './protos.js';
import { config } from '../config/entorno.js';

const utf8 = new TextDecoder();

function parsear(bytes) {
  const texto = utf8.decode(bytes);
  if (!texto) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

/** Consulta (evaluate): la responde un peer; no pasa por el orderer ni genera bloque. */
export async function evaluar(identidad, funcion, ...args) {
  try {
    const contrato = await obtenerContrato(identidad);
    return parsear(await contrato.evaluateTransaction(funcion, ...args.map(String)));
  } catch (e) {
    throw new ErrorFabric(clasificarError(e), 'EVALUACION');
  }
}

/**
 * Envía una transacción de escritura informando cada etapa.
 * @param {object} p
 * @param {string} p.identidad  identidad X.509 que firma
 * @param {string} p.funcion    función del chaincode
 * @param {string[]} p.args
 * @param {(etapa: string, datos: object) => Promise<void>} p.alEtapa
 */
export async function enviar({ identidad, funcion, args, alEtapa = async () => {} }) {
  let contrato;
  try {
    contrato = await obtenerContrato(identidad);
  } catch (e) {
    throw new ErrorFabric(clasificarError(e), 'CONEXION');
  }

  const propuesta = contrato.newProposal(funcion, { arguments: args.map(String) });
  const txId = propuesta.getTransactionId();
  await alEtapa('PROPUESTA_CREADA', {
    txId,
    detalle: `Propuesta ${funcion} firmada por ${identidad}; se envía al Gateway del peer de su organización.`,
  });

  let transaccion;
  try {
    transaccion = await propuesta.endorse();
  } catch (e) {
    throw new ErrorFabric(clasificarError(e), 'ENDOSO', { txId });
  }
  const endosantes = endosantesDeTransaccion(transaccion.getBytes());
  const resultado = parsear(transaccion.getResult());
  await alEtapa('ENDOSADA', {
    endosantes: endosantes.map((e) => e.mspId),
    detalle: `Endosada por ${endosantes.map((e) => `${e.nodo ?? e.cn} (${e.mspId})`).join(', ')}: ejecutaron ${funcion} y firmaron el mismo resultado.`,
  });

  let commit;
  try {
    commit = await transaccion.submit();
  } catch (e) {
    throw new ErrorFabric(clasificarError(e), 'ENVIO', { txId, endosantes });
  }
  await alEtapa('ENVIADA_ORDENAMIENTO', {
    detalle: 'Transacción endosada entregada al servicio de ordenamiento Raft; se espera el bloque.',
  });

  let estado;
  try {
    estado = await commit.getStatus();
  } catch (e) {
    throw new ErrorFabric(clasificarError(e), 'COMMIT', { txId, endosantes });
  }
  const bloque = Number(estado.blockNumber);
  const codigoValidacion = nombreCodigoValidacion(estado.code);
  if (!estado.successful) {
    throw new ErrorFabric(
      {
        tipo: 'VALIDACION',
        codigo: codigoValidacion,
        mensaje: `La transacción entró al bloque ${bloque}, pero los peers la marcaron inválida (${codigoValidacion}); no modificó el world state.`,
      },
      'COMMIT',
      { txId, bloque, codigoValidacion, endosantes },
    );
  }
  await alEtapa('CONFIRMADA', {
    bloque,
    codigoValidacion,
    resultado,
    detalle: `Incluida en el bloque ${bloque} y validada (${codigoValidacion}) por el peer; el world state se actualizó.`,
  });
  return { txId, bloque, codigoValidacion, endosantes, resultado };
}

/** Información de la cadena (altura y hash actual) vista desde un peer concreto. */
export async function infoCadena(identidad, aliasPeer) {
  const red = await obtenerRed(identidad, aliasPeer);
  const bytes = await red.getContract('qscc').evaluateTransaction('GetChainInfo', config.FABRIC_CANAL);
  return decodificarInfoCadena(bytes);
}

/**
 * Busca una transacción por su txId directamente en el ledger (qscc).
 * Devuelve null si la transacción no existe (p. ej. fue rechazada en el endoso y nunca llegó a un bloque).
 */
export async function transaccionPorId(identidad, txId) {
  const qscc = (await obtenerRed(identidad)).getContract('qscc');
  try {
    const tx = decodificarTransaccionProcesada(await qscc.evaluateTransaction('GetTransactionByID', config.FABRIC_CANAL, txId));
    const bloque = decodificarBloque(await qscc.evaluateTransaction('GetBlockByTxID', config.FABRIC_CANAL, txId));
    return { ...tx, bloque: bloque.numero };
  } catch (e) {
    const c = clasificarError(e);
    if (/no such transaction|not found|failed to get transaction/i.test(c.mensaje)) return null;
    throw new ErrorFabric(c, 'EVALUACION');
  }
}

/** Bloque completo decodificado (qscc GetBlockByNumber). */
export async function bloquePorNumero(identidad, numero) {
  const red = await obtenerRed(identidad);
  const bytes = await red.getContract('qscc').evaluateTransaction('GetBlockByNumber', config.FABRIC_CANAL, String(numero));
  return decodificarBloque(bytes);
}
