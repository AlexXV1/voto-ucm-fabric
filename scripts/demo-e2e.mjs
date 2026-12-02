#!/usr/bin/env node
/**
 * demo-e2e.mjs — Escenario completo de punta a punta contra la API real
 * (backend → Fabric Gateway → red → PostgreSQL). Sirve como prueba de
 * integración y como guion reproducible de la demostración.
 *
 * Requisitos: red arriba (network/red.sh up + chaincode), PostgreSQL y backend corriendo.
 * Uso:   node scripts/demo-e2e.mjs [--espera-apertura=75]
 * Salida: tabla en consola + evidencias/demo/<fecha>-demo-e2e.{json,md}
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.loadEnvFile(path.join(RAIZ, 'backend', '.env'));
const API = process.env.API_URL ?? `http://localhost:${process.env.PUERTO ?? 4000}/api`;
const ESPERA = Number((process.argv.find((a) => a.startsWith('--espera-apertura=')) ?? '=75').split('=')[1]);

const registro = [];
const sello = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
const ELECCION = `DEMO-${sello.slice(9, 15)}`;

async function api(metodo, ruta, { cuerpo, token } = {}) {
  const r = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { http: r.status, datos: await r.json().catch(() => null) };
}

/** Ejecuta un paso, compara con lo esperado y lo deja en el registro. */
async function paso(n, descripcion, esperado, fn) {
  const { http, datos } = await fn();
  const op = datos?.operacion;
  const fila = {
    paso: n,
    descripcion,
    http,
    estado: op?.estado ?? (http < 300 ? 'OK' : '-'),
    codigo: datos?.error?.codigo ?? op?.codigo_validacion ?? '',
    funcion: op?.funcion_chaincode ?? '',
    firmante: op ? `${op.identidad_fabric}@${op.msp_id}` : '',
    txId: op?.tx_id ? `${op.tx_id.slice(0, 12)}…` : '',
    bloque: op?.bloque ?? '',
    endosantes: op?.endosantes?.join('+') ?? '',
    mensaje: (datos?.error?.mensaje ?? '').slice(0, 140),
  };
  fila.cumple = esperado(http, datos) ? 'SÍ' : 'NO';
  registro.push({ ...fila, respuesta: datos });
  const marca = fila.cumple === 'SÍ' ? '✔' : '✘';
  console.log(`${marca} ${String(n).padStart(2)}. ${descripcion}\n     HTTP ${http} · ${fila.estado}${fila.codigo ? ` · ${fila.codigo}` : ''}${fila.bloque !== '' ? ` · bloque ${fila.bloque}` : ''}${fila.endosantes ? ` · endosantes ${fila.endosantes}` : ''}${fila.mensaje ? `\n     «${fila.mensaje}»` : ''}`);
  return datos;
}

const esCodigo = (codigo) => (_h, d) => d?.error?.codigo === codigo;
const confirmada = (h, d) => h === 201 && d?.operacion?.estado === 'CONFIRMADA';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log(`API: ${API}\nElección de prueba: ${ELECCION}\n`);
  const salud = await api('GET', '/salud');
  if (salud.http !== 200) throw new Error(`La API no está sana: ${JSON.stringify(salud.datos)}`);

  const antes = (await api('GET', '/operaciones/resumen')).datos.resumen;

  const comite = (await api('POST', '/auth/ingresar', { cuerpo: { usuario: 'comite', clave: process.env.CLAVE_OPERADOR_COMITE } })).datos;
  const observador = (await api('POST', '/auth/ingresar', { cuerpo: { usuario: 'observador', clave: process.env.CLAVE_OPERADOR_OBSERVADOR } })).datos;
  if (!comite?.token || !observador?.token) throw new Error('No se pudo iniciar sesión (revise las claves en backend/.env)');

  const inicio = new Date(Date.now() + ESPERA * 1000);
  const termino = new Date(inicio.getTime() + 30 * 60 * 1000);
  const eleccion = {
    id: ELECCION,
    titulo: 'Elección Centro de Estudiantes UCM 2026 (demo)',
    descripcion: 'Elección de directiva del centro de estudiantes. Datos de prueba.',
    fechaInicio: inicio.toISOString(),
    fechaTermino: termino.toISOString(),
    candidatos: [
      { id: 'L1', nombre: 'Lista Azul', descripcion: 'Transparencia y participación' },
      { id: 'L2', nombre: 'Lista Verde', descripcion: 'Bienestar estudiantil' },
      { id: 'BLANCO', nombre: 'Voto en blanco' },
    ],
  };
  const clave = process.env.CLAVE_ESTUDIANTES;
  const voto = (rut, candidatoId, c = clave) => api('POST', '/votos', { cuerpo: { eleccionId: ELECCION, rut, clave: c, candidatoId } });

  console.log('— Preparación (comité) —');
  await paso(1, 'Comité crea la elección (CrearEleccion)', confirmada, () =>
    api('POST', '/elecciones', { cuerpo: eleccion, token: comite.token }));
  await paso(2, 'Observador (sin rol comite) intenta crear una elección', esCodigo('ACCESO_DENEGADO'), () =>
    api('POST', '/elecciones', { cuerpo: { ...eleccion, id: `${ELECCION}-X` }, token: observador.token }));
  await paso(3, 'Comité registra el padrón anónimo (RegistrarVotantes)', (h, d) => h === 201 && d?.registrados > 0, async () => {
    const r = await api('POST', `/elecciones/${ELECCION}/padron`, { token: comite.token });
    return { http: r.http, datos: { ...r.datos, operacion: r.datos?.operaciones?.at(-1) ?? r.datos?.operacion } };
  });
  await paso(4, 'Comité intenta registrar el padrón otra vez (duplicado)', esCodigo('DUPLICADO'), () =>
    api('POST', `/elecciones/${ELECCION}/padron`, { token: comite.token }));
  await paso(5, 'Votante intenta votar antes de la apertura', esCodigo('ESTADO_NO_PERMITIDO'), () => voto('20111222-2', 'L1'));

  const faltan = inicio.getTime() - Date.now() + 2000;
  if (faltan > 0) {
    console.log(`\n… esperando ${Math.ceil(faltan / 1000)} s a que abra la votación (${inicio.toISOString()}) …\n`);
    await espera(faltan);
  }

  console.log('— Votación —');
  const v1 = await paso(6, 'Valentina vota por L1 (EmitirVoto)', confirmada, () => voto('20111222-2', 'L1'));
  await paso(7, 'Matías vota por L1', confirmada, () => voto('20.222.333-8', 'L1'));
  await paso(8, 'Catalina vota por L2', confirmada, () => voto('20333444-3', 'L2'));
  await paso(9, 'Benjamín vota en blanco', confirmada, () => voto('20444555-9', 'BLANCO'));
  await paso(10, 'Valentina intenta votar de nuevo (doble voto)', esCodigo('DUPLICADO'), () => voto('20111222-2', 'L2'));
  await paso(11, 'Javiera vota por una opción inexistente (L9)', esCodigo('FUERA_DE_RANGO'), () => voto('20555666-4', 'L9'));
  await paso(12, 'Ignacio (matrícula suspendida, fuera del padrón) intenta votar', esCodigo('NO_HABILITADO'), () =>
    voto('18999000-6', 'L1'));
  await paso(13, 'Tomás escribe mal su clave', esCodigo('AUTENTICACION_FALLIDA'), () => voto('20666777-K', 'L1', 'clave-incorrecta'));

  console.log('\n— Consultas (evaluate: sin bloque nuevo) —');
  const res = await api('GET', `/elecciones/${ELECCION}/resultados`);
  console.log('   Resultados:', res.datos.resultados.resultados.map((r) => `${r.candidatoId}=${r.votos}`).join(' · '),
    `| votos ${res.datos.resultados.totalVotos}/${res.datos.resultados.totalHabilitados} (${res.datos.resultados.participacion}%)`);
  const ver = await api('GET', `/votos/verificar?eleccionId=${ELECCION}&marca=${v1.comprobante.marca}`);
  console.log(`   Verificación del comprobante de Valentina: registrado=${ver.datos.verificacion.registrado} en tx ${ver.datos.verificacion.txId.slice(0, 12)}…`);
  const det = await api('GET', `/elecciones/${ELECCION}`);
  console.log(`   Integridad de metadatos off-chain vs hash on-chain: ${det.datos.eleccion.integridadMetadatos}`);
  const red = await api('GET', '/red/estado');
  console.log(`   Red: altura ${red.datos.altura}, peers sincronizados=${red.datos.sincronizados} (${red.datos.peers.map((p) => `${p.alias}:${p.altura}`).join(', ')})`);
  const blq = await api('GET', `/red/bloques/${v1.comprobante.bloque}`);
  const b = blq.datos.bloque;
  console.log(`   Bloque ${b.numero}: ${b.transacciones.map((t) => `${t.funcion} [${t.codigoValidacion}] endosada por ${t.endosantes.map((e) => e.mspId).join('+')}`).join('; ')}; enlace con bloque anterior verificado=${b.enlace?.verificado}; data_hash íntegro=${b.datosIntegros}`);

  const despues = (await api('GET', '/operaciones/resumen')).datos.resumen;
  console.log('\n— PostgreSQL: operaciones por estado (antes → después) —');
  const estados = [...new Set([...antes, ...despues].map((r) => r.estado))].sort();
  for (const e of estados) {
    const a = antes.find((r) => r.estado === e)?.cantidad ?? 0;
    const d = despues.find((r) => r.estado === e)?.cantidad ?? 0;
    console.log(`   ${e.padEnd(22)} ${String(a).padStart(3)} → ${String(d).padStart(3)}`);
  }

  const fallos = registro.filter((r) => r.cumple === 'NO');
  console.log(`\n${registro.length - fallos.length}/${registro.length} pasos con el resultado esperado.`);

  const dir = path.join(RAIZ, 'evidencias', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `${sello}-demo-e2e`);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ api: API, eleccion: ELECCION, antes, despues, resultados: res.datos, red: red.datos, bloque: b, pasos: registro }, null, 2));
  const md = [
    `# Demo de punta a punta — ${new Date().toLocaleString('es-CL')}`,
    '',
    `Elección: \`${ELECCION}\` · API: ${API}`,
    '',
    '| # | Paso | HTTP | Estado | Código | Firmante | Bloque | Endosantes | ¿Esperado? |',
    '|---|---|---|---|---|---|---|---|---|',
    ...registro.map((r) => `| ${r.paso} | ${r.descripcion} | ${r.http} | ${r.estado} | ${r.codigo} | ${r.firmante} | ${r.bloque} | ${r.endosantes} | ${r.cumple} |`),
    '',
    '## Mensajes de rechazo',
    '',
    ...registro.filter((r) => r.mensaje).map((r) => `- **Paso ${r.paso}** (${r.codigo}): ${r.respuesta?.error?.mensaje}`),
    '',
    `## Resultados: ${res.datos.resultados.resultados.map((r) => `${r.nombre} ${r.votos}`).join(' · ')}`,
    '',
    '## PostgreSQL — operaciones por estado (antes → después)',
    '',
    '| Estado | Antes | Después |',
    '|---|---|---|',
    ...estados.map((e) => `| ${e} | ${antes.find((r) => r.estado === e)?.cantidad ?? 0} | ${despues.find((r) => r.estado === e)?.cantidad ?? 0} |`),
  ].join('\n');
  fs.writeFileSync(`${base}.md`, `${md}\n`);
  console.log(`Evidencia: ${path.relative(RAIZ, base)}.{json,md}`);
  if (fallos.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
