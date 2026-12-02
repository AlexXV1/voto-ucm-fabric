/**
 * Cuentas de votantes con verificación del correo institucional.
 *
 * 1. solicitarCodigo(rut, correo, clave): si el RUT existe en el registro académico y el
 *    correo coincide con el registrado para ese RUT, se envía un código de 6 dígitos a ese
 *    correo. La clave elegida se guarda pendiente (bcrypt) y solo se aplica al verificar.
 * 2. verificarCodigo(rut, correo, código): activa la cuenta (o cambia la clave si ya existía).
 *
 * Seguridad:
 *  - Exigir que el correo coincida con el del registro académico impide crear una cuenta
 *    con el RUT de otra persona: hay que controlar el buzón institucional de ese RUT.
 *  - La respuesta de solicitarCodigo es siempre la misma: no revela qué RUT existen.
 *  - El código se guarda como hash, vence en CODIGO_VIGENCIA_MIN minutos, admite 5 intentos
 *    y queda anulado si se pide uno nuevo.
 *  - Todo es off-chain: la cuenta solo autentica. Quién puede votar lo decide el padrón.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config/entorno.js';
import { consultar, enTransaccion } from '../db/pool.js';
import { logger } from '../registro.js';
import * as personasRepo from '../repositorios/personasRepo.js';
import { ErrorHttp } from '../utilidades/errores.js';
import { normalizarRut, rutValido } from '../utilidades/rut.js';
import { enviarCorreo, mensajeCodigo } from './correoServicio.js';

export const MAX_INTENTOS = 5;
export const LARGO_MINIMO_CLAVE = 8;

export function generarCodigo() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Hash del código ligado al estudiante (el mismo código de otro estudiante no sirve). */
export function hashCodigo(estudianteId, codigo) {
  return crypto.createHash('sha256').update(`${estudianteId}:${codigo}`).digest('hex');
}

export function configuracionPublica() {
  return {
    dominioCorreo: config.CORREO_DOMINIO_ESTUDIANTES,
    vigenciaMinutos: config.CODIGO_VIGENCIA_MIN,
    largoMinimoClave: LARGO_MINIMO_CLAVE,
  };
}

const primerNombre = (nombre) => nombre.split(' ')[0];

export async function solicitarCodigo({ rut, correo, clave }) {
  const rutNormal = normalizarRut(rut);
  if (!rutValido(rutNormal)) throw new ErrorHttp(400, 'RUT_INVALIDO', 'El RUT no es válido. Revise el número y el dígito verificador.');
  const correoNormal = correo.trim().toLowerCase();
  const respuesta = {
    mensaje: `Si el RUT y el correo coinciden con el registro académico, enviamos un código de 6 dígitos a ${correoNormal}. Vence en ${config.CODIGO_VIGENCIA_MIN} minutos.`,
  };

  // La clave se procesa siempre (también si los datos no coinciden) para no revelar diferencias por tiempo.
  const claveHash = await bcrypt.hash(clave, 10);
  const estudiante = await personasRepo.estudiantePorRut(rutNormal);
  if (!estudiante || estudiante.correo !== correoNormal) {
    logger.info({ rutExiste: Boolean(estudiante) }, 'Solicitud de código sin coincidencia con el registro académico');
    return respuesta;
  }

  const codigo = generarCodigo();
  await enTransaccion(async (c) => {
    await c.query(
      'UPDATE verificaciones_correo SET anulado_en = now() WHERE estudiante_id = $1 AND usado_en IS NULL AND anulado_en IS NULL',
      [estudiante.id],
    );
    await c.query(
      `INSERT INTO verificaciones_correo (estudiante_id, codigo_hash, clave_pendiente_hash, expira_en)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [estudiante.id, hashCodigo(estudiante.id, codigo), claveHash, config.CODIGO_VIGENCIA_MIN],
    );
  });

  try {
    await enviarCorreo({
      para: estudiante.correo,
      ...mensajeCodigo({ nombre: primerNombre(estudiante.nombre), codigo, minutos: config.CODIGO_VIGENCIA_MIN }),
    });
  } catch (e) {
    logger.error({ err: e }, 'No se pudo enviar el correo de verificación');
    throw new ErrorHttp(503, 'CORREO_NO_DISPONIBLE', 'No se pudo enviar el correo de verificación. Intente nuevamente en unos minutos.');
  }
  return respuesta;
}

export async function verificarCodigo({ rut, correo, codigo }) {
  const invalido = (mensaje = 'El código no es válido o ya venció. Solicite uno nuevo.') =>
    new ErrorHttp(400, 'CODIGO_INVALIDO', mensaje);
  const estudiante = await personasRepo.estudiantePorRut(normalizarRut(rut));
  if (!estudiante || estudiante.correo !== correo.trim().toLowerCase()) throw invalido();

  const { rows } = await consultar(
    `SELECT id, codigo_hash, clave_pendiente_hash, intentos, expira_en < now() AS vencido
       FROM verificaciones_correo
      WHERE estudiante_id = $1 AND usado_en IS NULL AND anulado_en IS NULL
      ORDER BY creado_en DESC LIMIT 1`,
    [estudiante.id],
  );
  const v = rows[0];
  if (!v || v.vencido) throw invalido();
  if (v.intentos >= MAX_INTENTOS) {
    throw new ErrorHttp(429, 'CODIGO_BLOQUEADO', 'Se superó el número de intentos para este código. Solicite uno nuevo.');
  }

  const esperado = Buffer.from(v.codigo_hash, 'hex');
  const recibido = Buffer.from(hashCodigo(estudiante.id, codigo), 'hex');
  if (!crypto.timingSafeEqual(esperado, recibido)) {
    await consultar('UPDATE verificaciones_correo SET intentos = intentos + 1 WHERE id = $1', [v.id]);
    const quedan = MAX_INTENTOS - v.intentos - 1;
    throw invalido(
      quedan > 0 ? `Código incorrecto. Le quedan ${quedan} intento${quedan === 1 ? '' : 's'}.` : 'Código incorrecto. Solicite un código nuevo.',
    );
  }

  const cuentaNueva = !estudiante.cuenta_activada_en;
  await enTransaccion(async (c) => {
    await c.query(
      'UPDATE estudiantes SET clave_hash = $2, cuenta_activada_en = COALESCE(cuenta_activada_en, now()) WHERE id = $1',
      [estudiante.id, v.clave_pendiente_hash],
    );
    await c.query('UPDATE verificaciones_correo SET usado_en = now() WHERE id = $1', [v.id]);
  });

  return {
    mensaje: cuentaNueva
      ? 'Cuenta activada. Ya puede votar con su RUT y su clave.'
      : 'Clave actualizada. Ya puede votar con su RUT y la nueva clave.',
    nombre: primerNombre(estudiante.nombre),
    cuentaNueva,
    habilitado: estudiante.habilitado,
  };
}
