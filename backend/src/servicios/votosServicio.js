/**
 * Voto: autenticación del estudiante (simulada contra el padrón off-chain) y envío
 * de la credencial anónima al chaincode, firmado por la identidad de la mesa digital.
 *
 * Secreto del sufragio: la operación se registra SIN usuario ni RUT. El backend
 * solo decide si el estudiante se autenticó; si está habilitado o si ya votó lo
 * decide el chaincode con el padrón on-chain.
 */
import bcrypt from 'bcryptjs';
import { config } from '../config/entorno.js';
import { evaluar, transaccionPorId } from '../fabric/transacciones.js';
import * as personasRepo from '../repositorios/personasRepo.js';
import { credencialVotante } from '../utilidades/criptografia.js';
import { ErrorHttp } from '../utilidades/errores.js';
import { normalizarRut, rutValido } from '../utilidades/rut.js';
import { ErrorOperacion, ejecutar, registrarRechazoAplicacion } from './operacionesServicio.js';

const IDENTIDAD_MESA = 'mesa-digital';
// Hash de relleno: se compara igual aunque el RUT no exista, para no revelar por tiempo de respuesta qué RUT existen.
const HASH_RELLENO = bcrypt.hashSync('relleno-no-valido', 10);

export async function emitir({ eleccionId, rut, clave, candidatoId }) {
  const rutNormal = normalizarRut(rut);
  const estudiante = rutValido(rutNormal) ? await personasRepo.estudiantePorRut(rutNormal) : null;
  const claveOk = await bcrypt.compare(clave, estudiante?.clave_hash ?? HASH_RELLENO);

  if (!estudiante || !claveOk) {
    const mensaje =
      'RUT o clave incorrectos, o la cuenta aún no está activada: el votante no se autenticó y la solicitud no se envió a Fabric.';
    const operacion = await registrarRechazoAplicacion({
      tipo: 'EMITIR_VOTO',
      funcion: 'EmitirVoto',
      identidad: IDENTIDAD_MESA,
      eleccionId,
      solicitud: { eleccionId, candidatoId },
      codigo: 'AUTENTICACION_FALLIDA',
      mensaje,
    });
    throw new ErrorOperacion(operacion, {
      estadoHttp: 401,
      codigo: 'AUTENTICACION_FALLIDA',
      mensaje,
      etapa: 'APLICACION',
      tipo: 'APLICACION',
    });
  }

  const credencial = credencialVotante(config.CLAVE_CREDENCIALES, eleccionId, rutNormal);
  const { operacion, resultado } = await ejecutar({
    tipo: 'EMITIR_VOTO',
    funcion: 'EmitirVoto',
    identidad: IDENTIDAD_MESA,
    usuarioId: null,
    eleccionId,
    solicitud: { eleccionId, candidatoId },
    args: [eleccionId, credencial, candidatoId],
  });

  return {
    operacion,
    comprobante: {
      eleccionId,
      marca: credencial,
      candidatoId,
      txId: operacion.tx_id,
      bloque: operacion.bloque,
      emitidoEn: resultado?.emitidoEn ?? null,
    },
  };
}

/**
 * Verifica un comprobante, que puede ser:
 *  - el ID de una transacción: se busca en el ledger (qscc) y se lee qué voto contiene;
 *  - la marca de uso única del talón: se consulta VerificarVoto en el chaincode.
 * Ambos son hashes de 64 caracteres, por eso primero se intenta como transacción.
 */
export async function verificar(eleccionId, comprobante) {
  const lectura = config.FABRIC_IDENTIDAD_LECTURA;
  const tx = await transaccionPorId(lectura, comprobante);
  if (tx) {
    const transaccion = {
      txId: tx.txId,
      bloque: tx.bloque,
      codigoValidacion: tx.codigoValidacion,
      fecha: tx.fecha,
      funcion: tx.funcion,
      creador: tx.creador.mspId,
      endosantes: tx.endosantes.map((e) => e.mspId),
    };
    if (tx.chaincode !== config.FABRIC_CHAINCODE || tx.funcion !== 'EmitirVoto') {
      return { tipoComprobante: 'TRANSACCION', esVoto: false, transaccion };
    }
    const [eleccionTx, marca, candidatoTx] = tx.argumentos;
    const estado = await evaluar(lectura, 'VerificarVoto', eleccionTx, marca);
    return { tipoComprobante: 'TRANSACCION', esVoto: true, ...estado, candidatoEnTransaccion: candidatoTx, transaccion };
  }
  if (!eleccionId) {
    throw new ErrorHttp(
      404,
      'NO_ENCONTRADO',
      'No existe una transacción con ese ID en el ledger. Si es una marca de uso única, seleccione también la elección.',
    );
  }
  return { tipoComprobante: 'MARCA', esVoto: true, ...(await evaluar(lectura, 'VerificarVoto', eleccionId, comprobante)) };
}
