'use strict';

/**
 * Contexto simulado de Fabric para pruebas unitarias del chaincode.
 * Reproduce lo que usa el contrato: getState/putState, claves compuestas,
 * iteradores, marca de tiempo de la transacción, txID, eventos e identidad.
 * Las escrituras se aplican al "ledger" solo si la transacción no lanza error,
 * igual que en Fabric (una propuesta rechazada no modifica el world state).
 */

const SEP = '\u0000';

class LedgerSimulado {
  constructor() {
    this.estado = new Map();
    this.eventos = [];
    this.contadorTx = 0;
  }
}

function crearStub(ledger, { ahora, txId }) {
  const escrituras = new Map();
  const eventos = [];
  const leer = (k) => (escrituras.has(k) ? escrituras.get(k) : ledger.estado.get(k));
  return {
    escrituras,
    eventos,
    getTxID: () => txId,
    getDateTimestamp: () => new Date(ahora),
    getFunctionAndParameters: () => ({ fcn: 'FuncionInexistente', params: [] }),
    createCompositeKey: (tipo, attrs) => SEP + tipo + SEP + attrs.map((a) => a + SEP).join(''),
    getState: async (k) => leer(k) || Buffer.alloc(0),
    putState: async (k, v) => {
      escrituras.set(k, Buffer.from(v));
    },
    setEvent: (nombre, payload) => eventos.push({ nombre, payload: JSON.parse(Buffer.from(payload).toString()) }),
    getStateByPartialCompositeKey: async (tipo, attrs) => {
      const prefijo = SEP + tipo + SEP + attrs.map((a) => a + SEP).join('');
      const claves = [...new Set([...ledger.estado.keys(), ...escrituras.keys()])]
        .filter((k) => k.startsWith(prefijo))
        .sort();
      let i = 0;
      return {
        next: async () => (i < claves.length ? { value: { key: claves[i], value: leer(claves[i++]) }, done: false } : { done: true }),
        close: async () => {},
      };
    },
  };
}

function crearIdentidad({ mspId, cn, rol }) {
  return {
    getMSPID: () => mspId,
    getID: () => `x509::/C=US/ST=North Carolina/O=Hyperledger/OU=client/CN=${cn}::/C=US/CN=ca`,
    getAttributeValue: (nombre) => (nombre === 'rol' ? rol || null : null),
  };
}

/** Identidades equivalentes a las emitidas por las Fabric CA del proyecto. */
const IDENTIDADES = {
  comite: { mspId: 'ComiteMSP', cn: 'operador-comite', rol: 'comite' },
  mesa: { mspId: 'ComiteMSP', cn: 'mesa-digital', rol: 'mesa' },
  observador: { mspId: 'ObservadoresMSP', cn: 'observador1', rol: 'observador' },
  adminComite: { mspId: 'ComiteMSP', cn: 'comiteadmin', rol: null },
  impostor: { mspId: 'UniversidadMSP', cn: 'falso-comite', rol: 'comite' },
};

/**
 * Ejecuta una función del contrato como una transacción.
 * Si termina sin error, sus escrituras y eventos se aplican al ledger.
 */
async function invocar(ledger, contrato, funcion, args, { como = 'comite', ahora }) {
  ledger.contadorTx += 1;
  const txId = `tx${String(ledger.contadorTx).padStart(4, '0')}`;
  const stub = crearStub(ledger, { ahora, txId });
  const ctx = { stub, clientIdentity: crearIdentidad(IDENTIDADES[como]) };
  const respuesta = await contrato[funcion](ctx, ...args);
  for (const [k, v] of stub.escrituras) ledger.estado.set(k, v);
  ledger.eventos.push(...stub.eventos);
  return { respuesta: respuesta === undefined ? undefined : JSON.parse(respuesta), txId, eventos: stub.eventos };
}

module.exports = { LedgerSimulado, invocar, IDENTIDADES };
