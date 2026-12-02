/**
 * Conexiones al Fabric Gateway (las "cuatro piezas" de la clase 5):
 *   1. canal gRPC con TLS hacia el peer   2. identidad (MSP + certificado)
 *   3. firmante con la llave privada      4. connect() → Gateway
 * Se mantiene una conexión abierta por (identidad, peer) y se reutiliza.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import * as grpc from '@grpc/grpc-js';
import { connect, hash, signers } from '@hyperledger/fabric-gateway';
import { config } from '../config/entorno.js';
import { PEERS, leerCredenciales, obtenerIdentidad, rutaTlsCa } from './directorio.js';

const clientesGrpc = new Map(); // peer → grpc.Client
const gateways = new Map(); // "identidad@peer" → Gateway

async function clienteGrpc(alias) {
  if (clientesGrpc.has(alias)) return clientesGrpc.get(alias);
  const p = PEERS[alias];
  if (!p) throw new Error(`Peer desconocido: ${alias}`);
  const tlsRaiz = await fs.readFile(rutaTlsCa(p.org));
  const cliente = new grpc.Client(`localhost:${p.puerto}`, grpc.credentials.createSsl(tlsRaiz), {
    'grpc.ssl_target_name_override': p.host, // el certificado TLS del peer está emitido para su nombre DNS
  });
  clientesGrpc.set(alias, cliente);
  return cliente;
}

/**
 * Gateway para una identidad. Por defecto se conecta al peer de su organización.
 * @param {string} nombreIdentidad operador-comite | mesa-digital | observador1
 * @param {string} [aliasPeer]
 */
export async function obtenerGateway(nombreIdentidad, aliasPeer) {
  const id = obtenerIdentidad(nombreIdentidad);
  const peer = aliasPeer || id.peer;
  const clave = `${nombreIdentidad}@${peer}`;
  if (gateways.has(clave)) return gateways.get(clave);

  const cred = await leerCredenciales(nombreIdentidad);
  const gateway = connect({
    client: await clienteGrpc(peer),
    identity: { mspId: cred.mspId, credentials: cred.certificado },
    signer: signers.newPrivateKeySigner(crypto.createPrivateKey(cred.llavePrivada)),
    hash: hash.sha256,
    evaluateOptions: () => ({ deadline: Date.now() + config.FABRIC_PLAZO_EVALUAR }),
    endorseOptions: () => ({ deadline: Date.now() + config.FABRIC_PLAZO_ENDOSAR }),
    submitOptions: () => ({ deadline: Date.now() + config.FABRIC_PLAZO_ENVIAR }),
    commitStatusOptions: () => ({ deadline: Date.now() + config.FABRIC_PLAZO_COMMIT }),
  });
  gateways.set(clave, gateway);
  return gateway;
}

export async function obtenerRed(nombreIdentidad, aliasPeer) {
  return (await obtenerGateway(nombreIdentidad, aliasPeer)).getNetwork(config.FABRIC_CANAL);
}

export async function obtenerContrato(nombreIdentidad, aliasPeer) {
  return (await obtenerRed(nombreIdentidad, aliasPeer)).getContract(config.FABRIC_CHAINCODE);
}

export function cerrarConexiones() {
  for (const g of gateways.values()) g.close();
  for (const c of clientesGrpc.values()) c.close();
  gateways.clear();
  clientesGrpc.clear();
}
