/**
 * Directorio de la red: peers, identidades de aplicación y rutas a su material
 * criptográfico (generado por network/red.sh con las Fabric CA).
 * El navegador nunca recibe nada de esto: solo el backend lee certificados y llaves.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/entorno.js';

/** Peers de la red tal como se definieron en network/compose/compose-red.yaml */
export const PEERS = Object.freeze({
  'peer0.comite': { host: 'peer0.comite.example.com', puerto: 7051, org: 'comite', mspId: 'ComiteMSP', rol: 'Endosante y validador (ancla)' },
  'peer1.comite': { host: 'peer1.comite.example.com', puerto: 8051, org: 'comite', mspId: 'ComiteMSP', rol: 'Solo validador (sin chaincode)' },
  'peer0.universidad': { host: 'peer0.universidad.example.com', puerto: 9051, org: 'universidad', mspId: 'UniversidadMSP', rol: 'Endosante y validador (ancla)' },
  'peer0.observadores': { host: 'peer0.observadores.example.com', puerto: 10051, org: 'observadores', mspId: 'ObservadoresMSP', rol: 'Endosante y validador (ancla)' },
});

export const ORDERERS = Object.freeze([
  { host: 'orderer1.example.com', puerto: 7050, mspId: 'OrdererMSP' },
  { host: 'orderer2.example.com', puerto: 8050, mspId: 'OrdererMSP' },
  { host: 'orderer3.example.com', puerto: 9050, mspId: 'OrdererMSP' },
]);

/**
 * Identidades X.509 que usa el backend. Cada una se conecta al Gateway del peer
 * de su propia organización.
 */
export const IDENTIDADES = Object.freeze({
  'operador-comite': { org: 'comite', mspId: 'ComiteMSP', peer: 'peer0.comite', descripcion: 'Operador del Comité (rol=comite)' },
  'mesa-digital': { org: 'comite', mspId: 'ComiteMSP', peer: 'peer0.comite', descripcion: 'Mesa digital de votación (rol=mesa)' },
  observador1: { org: 'observadores', mspId: 'ObservadoresMSP', peer: 'peer0.observadores', descripcion: 'Observador de lista (rol=observador)' },
});

const dominio = (org) => `${org}.example.com`;

export function rutaTlsCa(org) {
  return path.join(
    config.RUTA_ORGANIZACIONES,
    'peerOrganizations',
    dominio(org),
    'tlsca',
    `tlsca.${dominio(org)}-cert.pem`,
  );
}

export function obtenerIdentidad(nombre) {
  const id = IDENTIDADES[nombre];
  if (!id) throw new Error(`Identidad Fabric desconocida: ${nombre}`);
  return { nombre, ...id };
}

/** Lee certificado y llave privada del MSP local de la identidad. */
export async function leerCredenciales(nombre) {
  const id = obtenerIdentidad(nombre);
  const msp = path.join(config.RUTA_ORGANIZACIONES, 'peerOrganizations', dominio(id.org), 'users', `${nombre}@${dominio(id.org)}`, 'msp');
  const certificado = await fs.readFile(path.join(msp, 'signcerts', 'cert.pem'));
  const keystore = path.join(msp, 'keystore');
  const archivos = await fs.readdir(keystore);
  if (archivos.length === 0) throw new Error(`No hay llave privada en ${keystore}`);
  const llavePrivada = await fs.readFile(path.join(keystore, archivos[0]));
  return { ...id, certificado, llavePrivada };
}
