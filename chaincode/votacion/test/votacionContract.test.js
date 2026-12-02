'use strict';

/**
 * Pruebas unitarias del chaincode "votacion" (node:test, sin dependencias extra).
 * Ejecutar:  npm test   (dentro de chaincode/votacion)
 */

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const VotacionContract = require('../lib/votacionContract');
const { serializar } = require('../lib/utilidades');
const { LedgerSimulado, invocar } = require('./contextoSimulado');

const HORA = 3600 * 1000;
const T0 = Date.parse('2026-12-01T12:00:00.000Z'); // "ahora" de referencia
const INICIO = new Date(T0 + 1 * HORA).toISOString();
const TERMINO = new Date(T0 + 5 * HORA).toISOString();
const DURANTE = T0 + 2 * HORA;
const DESPUES = T0 + 6 * HORA;

const CANDIDATOS = JSON.stringify([
  { id: 'L1', nombre: 'Lista Azul' },
  { id: 'L2', nombre: 'Lista Verde' },
  { id: 'BLANCO', nombre: 'Voto en blanco' },
]);
const META = crypto.createHash('sha256').update('metadatos').digest('hex');
const cred = (n) => crypto.createHash('sha256').update(`votante-${n}`).digest('hex');

/** Afirma que la promesa falla con el código indicado. */
async function rechaza(promesa, codigo, fragmento) {
  await assert.rejects(promesa, (err) => {
    assert.match(err.message, new RegExp(`^\\[${codigo}\\]`), `se esperaba [${codigo}] y llegó: ${err.message}`);
    if (fragmento) assert.match(err.message, fragmento);
    return true;
  });
}

describe('Chaincode votacion', () => {
  let ledger;
  let cc;
  const crear = (opciones = {}, args = {}) =>
    invocar(
      ledger,
      cc,
      'CrearEleccion',
      [
        args.id ?? 'CEE-2026',
        args.titulo ?? 'Elección Centro de Estudiantes 2026',
        args.candidatos ?? CANDIDATOS,
        args.inicio ?? INICIO,
        args.termino ?? TERMINO,
        args.meta ?? META,
      ],
      { ahora: T0, ...opciones },
    );
  const registrar = (creds, opciones = {}) =>
    invocar(ledger, cc, 'RegistrarVotantes', ['CEE-2026', JSON.stringify(creds)], { ahora: T0, ...opciones });
  const votar = (c, candidato, opciones = {}) =>
    invocar(ledger, cc, 'EmitirVoto', ['CEE-2026', c, candidato], { como: 'mesa', ahora: DURANTE, ...opciones });

  beforeEach(() => {
    ledger = new LedgerSimulado();
    cc = new VotacionContract();
  });

  describe('CrearEleccion', () => {
    it('crea la elección con estado PROGRAMADA y emite EleccionCreada', async () => {
      const { respuesta, eventos, txId } = await crear();
      assert.equal(respuesta.id, 'CEE-2026');
      assert.equal(respuesta.estado, 'PROGRAMADA');
      assert.equal(respuesta.candidatos.length, 3);
      assert.equal(respuesta.totalHabilitados, 0);
      assert.deepEqual(respuesta.creadaPor, { mspId: 'ComiteMSP', cn: 'operador-comite' });
      assert.equal(respuesta.txCreacion, txId);
      assert.equal(eventos[0].nombre, 'EleccionCreada');
      assert.equal(eventos[0].payload.opciones, 3);
    });

    it('rechaza una identidad sin rol comite (observador) con ACCESO_DENEGADO', async () => {
      await rechaza(crear({ como: 'observador' }), 'ACCESO_DENEGADO', /'observador1' de ObservadoresMSP/);
      assert.equal(ledger.estado.size, 0, 'una propuesta rechazada no escribe nada');
    });

    it('rechaza a la mesa digital (ComiteMSP pero rol mesa)', async () => {
      await rechaza(crear({ como: 'mesa' }), 'ACCESO_DENEGADO', /rol 'mesa'/);
    });

    it('rechaza al administrador sin atributo rol', async () => {
      await rechaza(crear({ como: 'adminComite' }), 'ACCESO_DENEGADO', /sin rol/);
    });

    it('rechaza rol comite emitido por otra organización', async () => {
      await rechaza(crear({ como: 'impostor' }), 'ACCESO_DENEGADO', /UniversidadMSP/);
    });

    it('rechaza un identificador duplicado', async () => {
      await crear();
      await rechaza(crear(), 'DUPLICADO', /Ya existe/);
    });

    it('rechaza menos de 2 o más de 10 opciones (FUERA_DE_RANGO)', async () => {
      await rechaza(crear({}, { candidatos: JSON.stringify([{ id: 'L1', nombre: 'Única' }]) }), 'FUERA_DE_RANGO');
      const once = Array.from({ length: 11 }, (_, i) => ({ id: `L${i + 1}`, nombre: `Lista ${i + 1}` }));
      await rechaza(crear({}, { candidatos: JSON.stringify(once) }), 'FUERA_DE_RANGO', /se recibieron 11/);
    });

    it('rechaza opciones repetidas', async () => {
      const rep = JSON.stringify([
        { id: 'L1', nombre: 'A' },
        { id: 'L1', nombre: 'B' },
      ]);
      await rechaza(crear({}, { candidatos: rep }), 'DUPLICADO', /repetida/);
    });

    it('rechaza fechas inconsistentes', async () => {
      await rechaza(crear({}, { inicio: new Date(T0 - HORA).toISOString() }), 'FUERA_DE_RANGO', /posterior al momento/);
      await rechaza(crear({}, { termino: INICIO }), 'FUERA_DE_RANGO', /término/);
      await rechaza(
        crear({}, { termino: new Date(T0 + 80 * HORA).toISOString() }),
        'FUERA_DE_RANGO',
        /máximo 72 horas/,
      );
      await rechaza(crear({}, { inicio: 'mañana' }), 'DATOS_INVALIDOS', /ISO 8601/);
    });

    it('valida formato de id, título, JSON y hash', async () => {
      await rechaza(crear({}, { id: 'cee 2026' }), 'DATOS_INVALIDOS');
      await rechaza(crear({}, { titulo: 'abc' }), 'DATOS_INVALIDOS');
      await rechaza(crear({}, { candidatos: '{no es json' }), 'DATOS_INVALIDOS');
      await rechaza(crear({}, { meta: 'abc123' }), 'DATOS_INVALIDOS', /SHA-256/);
    });
  });

  describe('RegistrarVotantes', () => {
    beforeEach(async () => {
      await crear();
    });

    it('registra compromisos y actualiza totalHabilitados', async () => {
      const { respuesta, eventos } = await registrar([cred(1), cred(2), cred(3)]);
      assert.deepEqual(respuesta, { eleccionId: 'CEE-2026', agregados: 3, totalHabilitados: 3 });
      assert.equal(eventos[0].nombre, 'VotantesRegistrados');
      await registrar([cred(4)]);
      const { respuesta: e } = await invocar(ledger, cc, 'ConsultarEleccion', ['CEE-2026'], { ahora: T0 });
      assert.equal(e.totalHabilitados, 4);
    });

    it('rechaza compromisos duplicados (en la solicitud y ya registrados)', async () => {
      await rechaza(registrar([cred(1), cred(1)]), 'DUPLICADO', /repetido/);
      await registrar([cred(1)]);
      await rechaza(registrar([cred(2), cred(1)]), 'DUPLICADO', /ya está registrado/);
    });

    it('rechaza compromisos con formato inválido', async () => {
      await rechaza(registrar(['12345']), 'DATOS_INVALIDOS');
      await rechaza(registrar([]), 'FUERA_DE_RANGO');
    });

    it('no permite cargar el padrón una vez iniciada la votación', async () => {
      await rechaza(registrar([cred(1)], { ahora: DURANTE }), 'ESTADO_NO_PERMITIDO', /ABIERTA/);
    });

    it('solo el comité puede cargar el padrón', async () => {
      await rechaza(registrar([cred(1)], { como: 'observador' }), 'ACCESO_DENEGADO');
    });

    it('falla con NO_ENCONTRADO para una elección inexistente', async () => {
      await rechaza(
        invocar(ledger, cc, 'RegistrarVotantes', ['NO-EXISTE', JSON.stringify([cred(1)])], { ahora: T0 }),
        'NO_ENCONTRADO',
      );
    });
  });

  describe('EmitirVoto', () => {
    beforeEach(async () => {
      await crear();
      await registrar([cred(1), cred(2), cred(3)]);
    });

    it('registra un voto válido y emite VotoEmitido', async () => {
      const { respuesta, eventos, txId } = await votar(cred(1), 'L1');
      assert.equal(respuesta.candidatoId, 'L1');
      assert.equal(respuesta.txId, txId);
      assert.equal(respuesta.marca, cred(1));
      assert.equal(eventos[0].nombre, 'VotoEmitido');
      assert.equal(eventos[0].payload.candidatoId, 'L1');
    });

    it('impide el doble voto con la misma credencial (DUPLICADO)', async () => {
      const { txId } = await votar(cred(1), 'L1');
      await rechaza(votar(cred(1), 'L2'), 'DUPLICADO', new RegExp(txId));
    });

    it('rechaza votar antes del inicio y después del término', async () => {
      await rechaza(votar(cred(1), 'L1', { ahora: T0 }), 'ESTADO_NO_PERMITIDO', /aún no comienza/);
      await rechaza(votar(cred(1), 'L1', { ahora: DESPUES }), 'ESTADO_NO_PERMITIDO', /cerró/);
    });

    it('rechaza una opción inexistente (FUERA_DE_RANGO)', async () => {
      await rechaza(votar(cred(1), 'L9'), 'FUERA_DE_RANGO', /Opciones válidas: L1, L2, BLANCO/);
    });

    it('rechaza una credencial fuera del padrón (NO_HABILITADO)', async () => {
      await rechaza(votar(cred(99), 'L1'), 'NO_HABILITADO');
    });

    it('solo la mesa digital puede emitir votos', async () => {
      await rechaza(votar(cred(1), 'L1', { como: 'comite' }), 'ACCESO_DENEGADO', /rol 'mesa'/);
      await rechaza(votar(cred(1), 'L1', { como: 'observador' }), 'ACCESO_DENEGADO');
    });
  });

  describe('Consultas', () => {
    beforeEach(async () => {
      await crear();
      await registrar([cred(1), cred(2), cred(3), cred(4)]);
      await votar(cred(1), 'L1');
      await votar(cred(2), 'L1');
      await votar(cred(3), 'L2');
    });

    it('ConsultarResultados recalcula el escrutinio desde los votos', async () => {
      const { respuesta } = await invocar(ledger, cc, 'ConsultarResultados', ['CEE-2026'], {
        como: 'observador',
        ahora: DESPUES,
      });
      assert.equal(respuesta.estado, 'CERRADA');
      assert.equal(respuesta.totalVotos, 3);
      assert.equal(respuesta.totalHabilitados, 4);
      assert.equal(respuesta.participacion, 75);
      assert.deepEqual(
        respuesta.resultados.map((r) => [r.candidatoId, r.votos]),
        [
          ['L1', 2],
          ['L2', 1],
          ['BLANCO', 0],
        ],
      );
    });

    it('VerificarVoto confirma el comprobante del votante', async () => {
      const { respuesta: si } = await invocar(ledger, cc, 'VerificarVoto', ['CEE-2026', cred(1)], {
        como: 'observador',
        ahora: DURANTE,
      });
      assert.equal(si.registrado, true);
      assert.equal(si.enPadron, true);
      assert.equal(si.candidatoId, 'L1');
      const { respuesta: no } = await invocar(ledger, cc, 'VerificarVoto', ['CEE-2026', cred(4)], {
        como: 'observador',
        ahora: DURANTE,
      });
      assert.equal(no.registrado, false);
      assert.equal(no.enPadron, true);
    });

    it('ListarElecciones devuelve las elecciones con su estado', async () => {
      const { respuesta } = await invocar(ledger, cc, 'ListarElecciones', [], { como: 'observador', ahora: DURANTE });
      assert.equal(respuesta.length, 1);
      assert.equal(respuesta[0].estado, 'ABIERTA');
    });
  });

  describe('Determinismo y robustez', () => {
    it('serializa con claves ordenadas (mismos bytes en todos los peers)', () => {
      assert.equal(serializar({ b: 1, a: { d: 2, c: [{ z: 1, y: 2 }] } }), '{"a":{"c":[{"y":2,"z":1}],"d":2},"b":1}');
    });

    it('el estado guardado no depende del reloj del peer, solo del de la transacción', async () => {
      const a = await crear({ ahora: T0 });
      ledger = new LedgerSimulado();
      const b = await crear({ ahora: T0 });
      assert.equal(a.respuesta.creadaEn, b.respuesta.creadaEn);
    });

    it('responde con un error explicativo ante una función inexistente', async () => {
      await rechaza(
        cc.unknownTransaction({ stub: { getFunctionAndParameters: () => ({ fcn: 'BorrarVotos' }) } }),
        'DATOS_INVALIDOS',
        /no existe/,
      );
    });
  });
});
