import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { credencialVotante, hashMetadatos, jsonCanonico } from '../../src/utilidades/criptografia.js';
import { digitoVerificador, normalizarRut, rutValido } from '../../src/utilidades/rut.js';

describe('RUT', () => {
  it('calcula el dígito verificador (incluye K y 0)', () => {
    assert.equal(digitoVerificador(20111222), '2');
    assert.equal(digitoVerificador(20666777), 'K');
    assert.equal(digitoVerificador(20888999), '0');
  });
  it('normaliza puntos, espacios y minúscula', () => {
    assert.equal(normalizarRut(' 20.666.777-k '), '20666777-K');
  });
  it('valida formato y dígito', () => {
    assert.equal(rutValido('20.111.222-2'), true);
    assert.equal(rutValido('20111222-3'), false);
    assert.equal(rutValido('abc'), false);
  });
});

describe('Credencial anónima (HMAC)', () => {
  const clave = 'x'.repeat(40);
  it('es determinista por elección y RUT (permite detectar el doble voto)', () => {
    assert.equal(credencialVotante(clave, 'E1', '20111222-2'), credencialVotante(clave, 'E1', '20111222-2'));
  });
  it('cambia entre elecciones y no contiene el RUT', () => {
    const a = credencialVotante(clave, 'E1', '20111222-2');
    const b = credencialVotante(clave, 'E2', '20111222-2');
    assert.notEqual(a, b);
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.ok(!a.includes('20111222'));
  });
  it('depende de la clave secreta', () => {
    assert.notEqual(credencialVotante(clave, 'E1', '1-9'), credencialVotante('y'.repeat(40), 'E1', '1-9'));
  });
});

describe('Hash de metadatos', () => {
  it('no depende del orden de las claves (JSON canónico)', () => {
    const a = { titulo: 'T', candidatos: [{ id: 'L1', nombre: 'A' }] };
    const b = { candidatos: [{ nombre: 'A', id: 'L1' }], titulo: 'T' };
    assert.equal(jsonCanonico(a), jsonCanonico(b));
    assert.equal(hashMetadatos(a), hashMetadatos(b));
  });
  it('cambia si se altera cualquier dato', () => {
    const a = { titulo: 'T', candidatos: [{ id: 'L1', nombre: 'A' }] };
    assert.notEqual(hashMetadatos(a), hashMetadatos({ ...a, titulo: 'T2' }));
  });
});
