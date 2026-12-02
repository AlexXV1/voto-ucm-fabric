#!/usr/bin/env node
/**
 * prueba-cuentas.mjs — Prueba de punta a punta de las cuentas de estudiantes:
 * registro con RUT + correo institucional + clave, código enviado por correo (leído desde
 * Mailpit), activación, y voto con la misma cuenta en DOS elecciones distintas.
 *
 * Requisitos: red + chaincode, PostgreSQL, Mailpit (backend/docker-compose.yaml) y backend.
 * El estudiante de prueba (por defecto 21111222-0, Martina) no debe haber votado en elecciones nuevas.
 * Uso:   node scripts/prueba-cuentas.mjs [--rut=21111222-0] [--espera-apertura=70]
 * Salida: evidencias/cuentas/<fecha>-prueba-cuentas.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.loadEnvFile(path.join(RAIZ, 'backend', '.env'));
const API = `http://localhost:${process.env.PUERTO ?? 4000}/api`;
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const arg = (n, d) => (process.argv.find((a) => a.startsWith(`--${n}=`)) ?? `=${d}`).split('=')[1];
const RUT = arg('rut', '21111222-0');
const ESPERA = Number(arg('espera-apertura', 70));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const pasos = [];
async function api(metodo, ruta, cuerpo, token) {
  const r = await fetch(API + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { http: r.status, datos: await r.json().catch(() => null) };
}
function registrar(descripcion, ok, detalle) {
  pasos.push({ descripcion, ok, detalle });
  console.log(`${ok ? '✔' : '✘'} ${descripcion}${detalle ? `\n     ${detalle}` : ''}`);
}

/** Último correo recibido por una dirección en Mailpit (o null). */
async function ultimoCorreo(direccion) {
  const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${direccion}`)}`);
  const { messages = [] } = await r.json();
  if (messages.length === 0) return null;
  return (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json();
}

async function main() {
  console.log(`API ${API} · Mailpit ${MAILPIT} · estudiante ${RUT}\n`);
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' }); // bandeja limpia para la prueba
  const { datos: cfg } = await api('GET', '/cuentas/configuracion');
  const clave = process.env.CLAVE_ESTUDIANTES;

  // Datos del estudiante según el registro académico (solo para la prueba: se leen del seed)
  const correo = { '21111222-0': 'martina.soto', '21222333-6': 'vicente.lagos', '21333444-1': 'josefa.diaz' }[RUT];
  if (!correo) throw new Error('Use un RUT de prueba sin cuenta: 21111222-0, 21222333-6 o 21333444-1');
  const CORREO = `${correo}.demo@${cfg.dominioCorreo}`;
  const NUEVA = `Clave-propia-${Date.now() % 10000}`;

  console.log('— Seguridad del registro —');
  let r = await api('POST', '/cuentas/solicitar-codigo', { rut: RUT, correo: 'alguien@gmail.com', clave: NUEVA });
  registrar('Correo de otro dominio es rechazado (400)', r.http === 400, r.datos?.error?.mensaje);

  r = await api('POST', '/cuentas/solicitar-codigo', { rut: RUT, correo: `matias.gonzalez.demo@${cfg.dominioCorreo}`, clave: NUEVA });
  await espera(800);
  const sinCorreo = (await ultimoCorreo(`matias.gonzalez.demo@${cfg.dominioCorreo}`)) === null;
  registrar(
    'RUT con el correo de OTRA persona: misma respuesta genérica y no se envía correo',
    r.http === 202 && sinCorreo,
    r.datos?.mensaje,
  );

  console.log('\n— Creación de la cuenta —');
  r = await api('POST', '/cuentas/solicitar-codigo', { rut: RUT, correo: CORREO, clave: NUEVA });
  registrar('Solicitud con RUT + correo correctos (202)', r.http === 202, r.datos?.mensaje);
  await espera(800);
  const correoRecibido = await ultimoCorreo(CORREO);
  const codigo = /\b(\d{6})\b/.exec(correoRecibido?.Text ?? '')?.[1];
  registrar('El código llegó al correo institucional (Mailpit)', Boolean(codigo), correoRecibido ? `Asunto: «${correoRecibido.Subject}»` : 'sin correo');

  const malo = codigo === '000000' ? '111111' : '000000';
  r = await api('POST', '/cuentas/verificar', { rut: RUT, correo: CORREO, codigo: malo });
  registrar('Código incorrecto: rechazado e informa intentos restantes', r.http === 400, r.datos?.error?.mensaje);

  r = await api('POST', '/cuentas/verificar', { rut: RUT, correo: CORREO, codigo });
  registrar('Código correcto: cuenta activada', r.http === 200 && r.datos?.cuentaNueva !== undefined, r.datos?.mensaje);

  r = await api('POST', '/cuentas/verificar', { rut: RUT, correo: CORREO, codigo });
  registrar('El mismo código no sirve dos veces', r.http === 400, r.datos?.error?.mensaje);

  console.log('\n— Una cuenta, varias elecciones —');
  const { datos: sesion } = await api('POST', '/auth/ingresar', { usuario: 'comite', clave: process.env.CLAVE_OPERADOR_COMITE });
  const inicio = new Date(Date.now() + ESPERA * 1000);
  const termino = new Date(inicio.getTime() + 2 * 3600 * 1000);
  const sufijo = String(Date.now()).slice(-5);
  const elecciones = [`CUENTA-A-${sufijo}`, `CUENTA-B-${sufijo}`];
  for (const [i, id] of elecciones.entries()) {
    const c = await api(
      'POST',
      '/elecciones',
      {
        id,
        titulo: i === 0 ? 'Elección Centro de Estudiantes (cuentas)' : 'Elección Federación (cuentas)',
        fechaInicio: inicio.toISOString(),
        fechaTermino: termino.toISOString(),
        candidatos: [
          { id: 'L1', nombre: 'Lista Azul' },
          { id: 'L2', nombre: 'Lista Verde' },
        ],
      },
      sesion.token,
    );
    const p = await api('POST', `/elecciones/${id}/padron`, null, sesion.token);
    registrar(`Elección ${id} creada y padrón registrado`, c.http === 201 && p.http === 201, `${p.datos?.registrados} credenciales`);
  }
  const faltan = inicio.getTime() - Date.now() + 2000;
  console.log(`\n… esperando ${Math.ceil(faltan / 1000)} s a que abran las votaciones …\n`);
  await espera(faltan);

  r = await api('POST', '/votos', { eleccionId: elecciones[0], rut: RUT, clave: clave, candidatoId: 'L1' });
  registrar('La clave de prueba común NO sirve para esta cuenta (cada estudiante creó la suya)', r.http === 401, r.datos?.error?.codigo);
  for (const id of elecciones) {
    r = await api('POST', '/votos', { eleccionId: id, rut: RUT, clave: NUEVA, candidatoId: 'L2' });
    registrar(
      `Voto con la cuenta recién creada en ${id}`,
      r.http === 201 && r.datos?.operacion?.estado === 'CONFIRMADA',
      `${r.datos?.operacion?.estado ?? r.datos?.error?.codigo} · bloque ${r.datos?.operacion?.bloque ?? '—'}`,
    );
  }

  const fallos = pasos.filter((p) => !p.ok).length;
  console.log(`\n${pasos.length - fallos}/${pasos.length} comprobaciones correctas.`);
  const dir = path.join(RAIZ, 'evidencias', 'cuentas');
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-prueba-cuentas.md`);
  fs.writeFileSync(
    archivo,
    [
      `# Prueba de cuentas de estudiantes — ${new Date().toLocaleString('es-CL')}`,
      '',
      `Estudiante: ${RUT} · correo ${CORREO} · elecciones ${elecciones.join(', ')}`,
      '',
      '| # | Comprobación | ¿OK? | Detalle |',
      '|---|---|---|---|',
      ...pasos.map((p, i) => `| ${i + 1} | ${p.descripcion} | ${p.ok ? 'SÍ' : 'NO'} | ${(p.detalle ?? '').replace(/\|/g, '/')} |`),
      '',
    ].join('\n'),
  );
  console.log(`Evidencia: ${path.relative(RAIZ, archivo)}`);
  if (fallos) process.exitCode = 1;
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
