/**
 * Pruebas de la API que no requieren red Fabric ni base de datos:
 * validación de forma, autenticación obligatoria y rutas inexistentes.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { crearApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

process.env.NIVEL_LOG = 'silent';
const app = crearApp();
after(() => pool.end());

describe('API — validación y autenticación', () => {
  it('responde 404 con formato de error estándar en rutas inexistentes', async () => {
    const r = await request(app).get('/api/no-existe');
    assert.equal(r.status, 404);
    assert.equal(r.body.error.codigo, 'RUTA_NO_ENCONTRADA');
  });

  it('exige sesión para crear una elección', async () => {
    const r = await request(app).post('/api/elecciones').send({});
    assert.equal(r.status, 401);
    assert.equal(r.body.error.codigo, 'NO_AUTENTICADO');
  });

  it('rechaza tokens inválidos', async () => {
    const r = await request(app).post('/api/elecciones/X/padron').set('Authorization', 'Bearer abc.def.ghi');
    assert.equal(r.status, 401);
  });

  it('valida la forma del voto antes de tocar Fabric', async () => {
    const r = await request(app).post('/api/votos').send({ eleccionId: 'E1', rut: '', candidatoId: 'L1' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.codigo, 'SOLICITUD_INVALIDA');
    const campos = r.body.error.detalles.map((d) => d.campo);
    assert.ok(campos.includes('rut'));
    assert.ok(campos.includes('clave'));
  });

  it('rechaza JSON mal formado', async () => {
    const r = await request(app).post('/api/votos').set('Content-Type', 'application/json').send('{"a":');
    assert.equal(r.status, 400);
    assert.equal(r.body.error.codigo, 'JSON_INVALIDO');
  });

  it('valida parámetros (número de bloque, uuid de operación)', async () => {
    assert.equal((await request(app).get('/api/red/bloques/-1')).status, 400);
    assert.equal((await request(app).get('/api/operaciones/no-es-uuid')).status, 400);
  });

  it('aplica cabeceras de seguridad (helmet) y oculta x-powered-by', async () => {
    const r = await request(app).get('/api/no-existe');
    assert.equal(r.headers['x-powered-by'], undefined);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  });
});
