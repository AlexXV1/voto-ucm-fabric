/**
 * Elecciones: combina lo que dice el ledger (fuente de verdad: reglas, fechas,
 * padrón anónimo, votos) con los metadatos off-chain de PostgreSQL, y verifica
 * que estos no hayan sido alterados comparando su hash con el registrado on-chain.
 */
import { config } from '../config/entorno.js';
import { evaluar } from '../fabric/transacciones.js';
import * as eleccionesRepo from '../repositorios/eleccionesRepo.js';
import * as personasRepo from '../repositorios/personasRepo.js';
import { credencialVotante, hashMetadatos } from '../utilidades/criptografia.js';
import { ErrorHttp } from '../utilidades/errores.js';
import { ejecutar } from './operacionesServicio.js';

const LOTE_PADRON = 500;

function combinar(enCadena, fila) {
  let integridad = 'SIN_METADATOS';
  if (fila) integridad = hashMetadatos(fila.metadatos) === enCadena.metadatosHash ? 'VERIFICADA' : 'ALTERADA';
  return {
    ...enCadena,
    descripcion: fila?.descripcion ?? null,
    metadatos: fila?.metadatos ?? null,
    integridadMetadatos: integridad,
    bloqueCreacion: fila?.bloque_creacion ?? null,
  };
}

export async function listar() {
  const enCadena = await evaluar(config.FABRIC_IDENTIDAD_LECTURA, 'ListarElecciones');
  const filas = await eleccionesRepo.listarPorIds(enCadena.map((e) => e.id));
  const porId = new Map(filas.map((f) => [f.id, f]));
  return enCadena.map((e) => combinar(e, porId.get(e.id)));
}

export async function obtener(id) {
  const enCadena = await evaluar(config.FABRIC_IDENTIDAD_LECTURA, 'ConsultarEleccion', id);
  return combinar(enCadena, await eleccionesRepo.obtener(id));
}

export function resultados(id) {
  return evaluar(config.FABRIC_IDENTIDAD_LECTURA, 'ConsultarResultados', id);
}

/** CrearEleccion: firma la identidad Fabric asociada al operador que inició sesión. */
export async function crear(usuario, datos) {
  const candidatos = datos.candidatos.map((c) => ({ id: c.id, nombre: c.nombre, descripcion: c.descripcion ?? '' }));
  const metadatos = { titulo: datos.titulo, descripcion: datos.descripcion ?? '', candidatos };
  const metadatosHash = hashMetadatos(metadatos);
  const candidatosEnCadena = candidatos.map(({ id, nombre }) => ({ id, nombre }));

  const { operacion, resultado } = await ejecutar({
    tipo: 'CREAR_ELECCION',
    funcion: 'CrearEleccion',
    identidad: usuario.identidad,
    usuarioId: usuario.id,
    eleccionId: datos.id,
    solicitud: {
      id: datos.id,
      titulo: datos.titulo,
      candidatos: candidatosEnCadena,
      fechaInicio: datos.fechaInicio,
      fechaTermino: datos.fechaTermino,
      metadatosHash,
    },
    args: [datos.id, datos.titulo, JSON.stringify(candidatosEnCadena), datos.fechaInicio, datos.fechaTermino, metadatosHash],
  });

  await eleccionesRepo.guardar({
    id: resultado.id,
    titulo: resultado.titulo,
    descripcion: metadatos.descripcion,
    fechaInicio: resultado.fechaInicio,
    fechaTermino: resultado.fechaTermino,
    metadatos,
    metadatosHash,
    txId: operacion.tx_id,
    bloque: operacion.bloque,
    creadaPor: usuario.id,
  });
  return { operacion, eleccion: resultado };
}

/**
 * RegistrarVotantes: calcula la credencial anónima de cada estudiante habilitado
 * y la registra en el ledger por lotes. Los RUT nunca salen del backend.
 */
export async function registrarPadron(usuario, eleccionId) {
  const ruts = await personasRepo.rutsHabilitados();
  if (ruts.length === 0) throw new ErrorHttp(409, 'PADRON_VACIO', 'No hay estudiantes habilitados en el padrón off-chain.');
  const credenciales = ruts.map((rut) => credencialVotante(config.CLAVE_CREDENCIALES, eleccionId, rut));

  const lotes = [];
  for (let i = 0; i < credenciales.length; i += LOTE_PADRON) lotes.push(credenciales.slice(i, i + LOTE_PADRON));

  const operaciones = [];
  for (const [i, lote] of lotes.entries()) {
    const { operacion } = await ejecutar({
      tipo: 'REGISTRAR_PADRON',
      funcion: 'RegistrarVotantes',
      identidad: usuario.identidad,
      usuarioId: usuario.id,
      eleccionId,
      solicitud: { eleccionId, cantidad: lote.length, lote: i + 1, lotes: lotes.length },
      args: [eleccionId, JSON.stringify(lote)],
    });
    await eleccionesRepo.sumarPadron(eleccionId, lote.length);
    operaciones.push(operacion);
  }
  return { eleccionId, registrados: credenciales.length, operaciones };
}

export const resumenPadron = () => personasRepo.resumenPadron();
