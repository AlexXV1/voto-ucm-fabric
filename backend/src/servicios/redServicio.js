/**
 * Estado de la red y explorador de bloques (vía qscc).
 * La altura se consulta peer por peer para mostrar que todos tienen la misma cadena.
 */
import { config } from '../config/entorno.js';
import { ORDERERS, PEERS } from '../fabric/directorio.js';
import { clasificarError } from '../fabric/errores.js';
import { bloquePorNumero, infoCadena } from '../fabric/transacciones.js';
import { ErrorHttp } from '../utilidades/errores.js';

const LECTURA = () => config.FABRIC_IDENTIDAD_LECTURA;
export const POLITICA_ENDOSO = "OutOf(2, 'ComiteMSP.peer', 'UniversidadMSP.peer', 'ObservadoresMSP.peer')";

export async function estado() {
  const peers = await Promise.all(
    Object.entries(PEERS).map(async ([alias, p]) => {
      try {
        return { alias, ...p, disponible: true, ...(await infoCadena(LECTURA(), alias)) };
      } catch (e) {
        return { alias, ...p, disponible: false, error: clasificarError(e).mensaje };
      }
    }),
  );
  const activos = peers.filter((p) => p.disponible);
  const referencia = activos.reduce((a, p) => (!a || p.altura > a.altura ? p : a), null);
  return {
    canal: config.FABRIC_CANAL,
    chaincode: config.FABRIC_CHAINCODE,
    politicaEndoso: POLITICA_ENDOSO,
    consenso: 'Raft (etcdraft) con 3 nodos, que tolera la caída de uno',
    altura: referencia?.altura ?? null,
    sincronizados: activos.length > 0 && activos.every((p) => p.hashBloqueActual === referencia.hashBloqueActual),
    peers,
    orderers: ORDERERS,
  };
}

export async function bloque(numero) {
  let b;
  try {
    b = await bloquePorNumero(LECTURA(), numero);
  } catch (e) {
    const c = clasificarError(e);
    if (/not found|could not find|no such|out of range|beyond/i.test(c.mensaje)) {
      throw new ErrorHttp(404, 'NO_ENCONTRADO', `El bloque ${numero} no existe en ${config.FABRIC_CANAL}.`);
    }
    throw new ErrorHttp(502, c.codigo, c.mensaje);
  }
  let enlace = null;
  if (numero > 0) {
    const anterior = await bloquePorNumero(LECTURA(), numero - 1);
    enlace = { hashCabeceraAnterior: anterior.hashCabecera, verificado: anterior.hashCabecera === b.hashAnterior };
  }
  return { ...b, enlace };
}

/** Resumen de los últimos bloques (más reciente primero). */
export async function ultimosBloques(cantidad = 8) {
  const info = await infoCadena(LECTURA());
  const desde = Math.max(0, info.altura - cantidad);
  const numeros = [];
  for (let n = info.altura - 1; n >= desde; n -= 1) numeros.push(n);
  const bloques = await Promise.all(numeros.map((n) => bloquePorNumero(LECTURA(), n)));
  return {
    altura: info.altura,
    bloques: bloques.map((b) => ({
      numero: b.numero,
      hashCabecera: b.hashCabecera,
      cantidadTransacciones: b.cantidadTransacciones,
      transacciones: b.transacciones.map(({ txId, tipo, chaincode, funcion, codigoValidacion, fecha, endosantes, creador }) => ({
        txId,
        tipo,
        chaincode,
        funcion,
        codigoValidacion,
        fecha,
        creador: creador.mspId,
        endosantes: endosantes.map((e) => e.mspId),
      })),
    })),
  };
}
