import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { crearApp } from '../../src/app.js';
import { config } from '../../src/config/entorno.js';
import { pool } from '../../src/db/pool.js';
import { solicitarCodigo, verificarCodigo } from '../../src/rutas/esquemas.js';
import { generarCodigo, hashCodigo } from '../../src/servicios/cuentasServicio.js';

process.env.NIVEL_LOG = 'silent';
const app = crearApp();
after(() => pool.end());
const DOM = config.CORREO_DOMINIO_ESTUDIANTES;

describe('Código de verificación', () => {
  it('tiene siempre 6 dígitos (incluye ceros a la izquierda) y varía', () => {
    const codigos = Array.from({ length: 500 }, generarCodigo);
    assert.ok(codigos.every((c) => /^\d{6}$/.test(c)));
    assert.ok(new Set(codigos).size > 450, 'los códigos deben ser aleatorios');
  });

  it('se guarda como hash ligado al estudiante (el mismo código de otro estudiante no sirve)', () => {
    assert.equal(hashCodigo(7, '123456'), hashCodigo(7, '123456'));
    assert.notEqual(hashCodigo(7, '123456'), hashCodigo(8, '123456'));
    assert.match(hashCodigo(7, '123456'), /^[0-9a-f]{64}$/);
  });
});

describe('Validación de la solicitud de cuenta', () => {
  const base = { rut: '21111222-0', correo: `martina.soto@${DOM}`, clave: 'una-clave-larga' };

  it(`exige un correo @${DOM} y lo normaliza a minúsculas`, () => {
    assert.equal(solicitarCodigo.safeParse({ ...base, correo: 'martina@gmail.com' }).success, false);
    assert.equal(solicitarCodigo.safeParse({ ...base, correo: `martina@${DOM}.falso.com` }).success, false);
    const r = solicitarCodigo.safeParse({ ...base, correo: ` Martina.Soto@${DOM.toUpperCase()} ` });
    assert.equal(r.success, true);
    assert.equal(r.data.correo, `martina.soto@${DOM}`);
  });

  it('exige una clave de al menos 8 caracteres', () => {
    assert.equal(solicitarCodigo.safeParse({ ...base, clave: 'corta' }).success, false);
  });

  it('el código debe tener exactamente 6 dígitos', () => {
    const v = { rut: base.rut, correo: base.correo };
    assert.equal(verificarCodigo.safeParse({ ...v, codigo: '12345' }).success, false);
    assert.equal(verificarCodigo.safeParse({ ...v, codigo: '12a456' }).success, false);
    assert.equal(verificarCodigo.safeParse({ ...v, codigo: '012345' }).success, true);
  });

  it('la API rechaza correos de otro dominio antes de tocar la base de datos', async () => {
    const r = await request(app).post('/api/cuentas/solicitar-codigo').send({ ...base, correo: 'x@gmail.com' });
    assert.equal(r.status, 400);
    assert.match(r.body.error.mensaje, new RegExp(DOM.replace('.', '\\.')));
  });

  it('publica la configuración que necesita el formulario', async () => {
    const r = await request(app).get('/api/cuentas/configuracion');
    assert.equal(r.status, 200);
    assert.equal(r.body.dominioCorreo, DOM);
    assert.equal(r.body.largoMinimoClave, 8);
  });
});
