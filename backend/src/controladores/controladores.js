/**
 * Controladores: traducen HTTP ↔ servicios. No contienen lógica de negocio.
 * Express 5 propaga automáticamente los errores de funciones async.
 */
import { pool } from '../db/pool.js';
import { infoCadena } from '../fabric/transacciones.js';
import { config } from '../config/entorno.js';
import * as auth from '../servicios/authServicio.js';
import * as cuentas from '../servicios/cuentasServicio.js';
import * as elecciones from '../servicios/eleccionesServicio.js';
import * as operaciones from '../servicios/operacionesServicio.js';
import * as red from '../servicios/redServicio.js';
import * as votos from '../servicios/votosServicio.js';
import { noEncontrado } from '../utilidades/errores.js';

export async function salud(_req, res) {
  const r = { estado: 'ok', baseDatos: { ok: false }, fabric: { ok: false } };
  try {
    await pool.query('SELECT 1');
    r.baseDatos.ok = true;
  } catch (e) {
    r.baseDatos.error = e.message;
  }
  try {
    const info = await infoCadena(config.FABRIC_IDENTIDAD_LECTURA);
    r.fabric = { ok: true, canal: config.FABRIC_CANAL, altura: info.altura };
  } catch (e) {
    r.fabric.error = e.message;
  }
  if (!r.baseDatos.ok || !r.fabric.ok) r.estado = 'degradado';
  res.status(r.estado === 'ok' ? 200 : 503).json(r);
}

export const ingresar = async (req, res) => res.json(await auth.ingresar(req.validado.body.usuario, req.validado.body.clave));
export const yo = (req, res) => res.json({ usuario: req.usuario });

export const listarElecciones = async (_req, res) => res.json({ elecciones: await elecciones.listar() });
export const obtenerEleccion = async (req, res) => res.json({ eleccion: await elecciones.obtener(req.validado.params.id) });
export const resultados = async (req, res) => res.json({ resultados: await elecciones.resultados(req.validado.params.id) });
export const crearEleccion = async (req, res) => res.status(201).json(await elecciones.crear(req.usuario, req.validado.body));
export const registrarPadron = async (req, res) =>
  res.status(201).json(await elecciones.registrarPadron(req.usuario, req.validado.params.id));
export const resumenPadron = async (_req, res) => res.json({ padron: await elecciones.resumenPadron() });

export const emitirVoto = async (req, res) => res.status(201).json(await votos.emitir(req.validado.body));
export const verificarVoto = async (req, res) =>
  res.json({ verificacion: await votos.verificar(req.validado.query.eleccionId, req.validado.query.comprobante) });

export const listarOperaciones = async (req, res) => res.json(await operaciones.listar(req.validado.query));
export const resumenOperaciones = async (_req, res) => res.json({ resumen: await operaciones.resumen() });
export async function obtenerOperacion(req, res) {
  const op = await operaciones.obtener(req.validado.params.id);
  if (!op) throw noEncontrado('La operación no existe.');
  res.json({ operacion: op });
}

export const estadoRed = async (_req, res) => res.json(await red.estado());
export const ultimosBloques = async (_req, res) => res.json(await red.ultimosBloques());
export const bloque = async (req, res) => res.json({ bloque: await red.bloque(req.validado.params.numero) });

export const configuracionCuentas = (_req, res) => res.json(cuentas.configuracionPublica());
export const solicitarCodigo = async (req, res) => res.status(202).json(await cuentas.solicitarCodigo(req.validado.body));
export const verificarCodigo = async (req, res) => res.json(await cuentas.verificarCodigo(req.validado.body));
