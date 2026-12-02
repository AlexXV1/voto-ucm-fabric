/**
 * Decodificación de estructuras protobuf de Fabric:
 *  - endosantes de una transacción ya endosada (antes de enviarla al orderer)
 *  - bloques completos obtenidos con qscc (encabezado, transacciones, códigos de validación)
 *  - verificación del encadenamiento: hash del encabezado y data_hash
 */
import crypto from 'node:crypto';
import { common, gateway as gw, msp, peer } from '@hyperledger/fabric-protos';

const utf8 = new TextDecoder();

/** Nombre del código de validación (TxValidationCode) a partir de su número. */
const CODIGOS_VALIDACION = Object.fromEntries(Object.entries(peer.TxValidationCode).map(([k, v]) => [v, k]));
export const nombreCodigoValidacion = (n) => CODIGOS_VALIDACION[n] ?? `CODIGO_${n}`;

const TIPOS_CABECERA = Object.fromEntries(Object.entries(common.HeaderType).map(([k, v]) => [v, k]));

const hex = (u8) => Buffer.from(u8 ?? []).toString('hex');

/** "MSP · CN" de una identidad serializada (certificado X.509 + MSP ID). */
function describirIdentidad(bytes) {
  const id = msp.SerializedIdentity.deserializeBinary(bytes);
  let cn = null;
  let emisor = null;
  try {
    const cert = new crypto.X509Certificate(Buffer.from(id.getIdBytes_asU8()));
    cn = (/CN=([^\n,]+)/.exec(cert.subject) || [])[1] ?? null;
    emisor = (/CN=([^\n,]+)/.exec(cert.issuer) || [])[1] ?? null;
  } catch {
    /* identidad no X.509 */
  }
  // Nombre del nodo: CN "peer0" emitido por "ca.comite.example.com" → peer0.comite.example.com
  const nodo = cn && emisor && emisor.startsWith('ca.') ? `${cn}.${emisor.slice(3)}` : cn;
  return { mspId: id.getMspid(), cn, nodo };
}

function endosantesDeAccion(accionBytes) {
  const cap = peer.ChaincodeActionPayload.deserializeBinary(accionBytes);
  return cap
    .getAction()
    .getEndorsementsList()
    .map((e) => describirIdentidad(e.getEndorser_asU8()));
}

/** Endosantes de una transacción endosada (bytes de gateway.PreparedTransaction). */
export function endosantesDeTransaccion(bytesPreparada) {
  try {
    const preparada = gw.PreparedTransaction.deserializeBinary(bytesPreparada);
    const payload = common.Payload.deserializeBinary(preparada.getEnvelope().getPayload_asU8());
    const tx = peer.Transaction.deserializeBinary(payload.getData_asU8());
    return endosantesDeAccion(tx.getActionsList()[0].getPayload_asU8());
  } catch {
    return [];
  }
}

/**
 * Hash del encabezado de un bloque, igual que protoutil.BlockHeaderHash de Fabric:
 * SHA-256 de la codificación ASN.1 DER de { Number INTEGER, PreviousHash OCTET STRING, DataHash OCTET STRING }.
 */
export function hashCabecera(numero, hashAnterior, hashDatos) {
  const largo = (n) => {
    if (n < 0x80) return Buffer.from([n]);
    const bytes = [];
    for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const tlv = (tag, contenido) => Buffer.concat([Buffer.from([tag]), largo(contenido.length), contenido]);
  let n = BigInt(numero);
  const bytesNum = [];
  do {
    bytesNum.unshift(Number(n & 0xffn));
    n >>= 8n;
  } while (n > 0n);
  if (bytesNum[0] & 0x80) bytesNum.unshift(0); // entero positivo en complemento a dos
  const der = tlv(
    0x30,
    Buffer.concat([tlv(0x02, Buffer.from(bytesNum)), tlv(0x04, Buffer.from(hashAnterior)), tlv(0x04, Buffer.from(hashDatos))]),
  );
  return crypto.createHash('sha256').update(der).digest('hex');
}

/** Decodifica un bloque (bytes de common.Block) a un objeto legible. */
export function decodificarBloque(bytes) {
  const bloque = common.Block.deserializeBinary(bytes);
  const cab = bloque.getHeader();
  const datos = bloque.getData().getDataList_asU8();
  const filtro = bloque.getMetadata().getMetadataList_asU8()[common.BlockMetadataIndex.TRANSACTIONS_FILTER] ?? new Uint8Array();

  const numero = Number(cab.getNumber());
  const hashAnterior = cab.getPreviousHash_asU8();
  const hashDatos = cab.getDataHash_asU8();
  const hashDatosCalculado = crypto.createHash('sha256').update(Buffer.concat(datos.map((d) => Buffer.from(d)))).digest('hex');

  const transacciones = datos.map((envBytes, i) => {
    const env = common.Envelope.deserializeBinary(envBytes);
    const payload = common.Payload.deserializeBinary(env.getPayload_asU8());
    const ch = common.ChannelHeader.deserializeBinary(payload.getHeader().getChannelHeader_asU8());
    const sh = common.SignatureHeader.deserializeBinary(payload.getHeader().getSignatureHeader_asU8());
    const tipo = TIPOS_CABECERA[ch.getType()] ?? String(ch.getType());
    const tx = {
      indice: i,
      txId: ch.getTxId() || null,
      tipo,
      fecha: ch.getTimestamp() ? ch.getTimestamp().toDate().toISOString() : null,
      creador: describirIdentidad(sh.getCreator_asU8()),
      codigoValidacion: filtro.length > i ? nombreCodigoValidacion(filtro[i]) : null,
      chaincode: null,
      funcion: null,
      endosantes: [],
    };
    if (ch.getType() === common.HeaderType.ENDORSER_TRANSACTION) {
      try {
        const t = peer.Transaction.deserializeBinary(payload.getData_asU8());
        const accion = t.getActionsList()[0].getPayload_asU8();
        const cap = peer.ChaincodeActionPayload.deserializeBinary(accion);
        const cpp = peer.ChaincodeProposalPayload.deserializeBinary(cap.getChaincodeProposalPayload_asU8());
        const spec = peer.ChaincodeInvocationSpec.deserializeBinary(cpp.getInput_asU8()).getChaincodeSpec();
        tx.chaincode = spec.getChaincodeId().getName();
        const args = spec.getInput().getArgsList_asU8();
        tx.funcion = args.length ? utf8.decode(args[0]) : null;
        tx.endosantes = endosantesDeAccion(accion);
      } catch {
        /* transacción sin formato de chaincode */
      }
    }
    return tx;
  });

  return {
    numero,
    hashAnterior: hex(hashAnterior),
    hashDatos: hex(hashDatos),
    hashDatosCalculado,
    datosIntegros: hashDatosCalculado === hex(hashDatos),
    hashCabecera: hashCabecera(numero, hashAnterior, hashDatos),
    cantidadTransacciones: transacciones.length,
    transacciones,
  };
}

/**
 * Decodifica peer.ProcessedTransaction (respuesta de qscc GetTransactionByID):
 * función invocada, argumentos, creador, endosantes y código de validación.
 */
export function decodificarTransaccionProcesada(bytes) {
  const procesada = peer.ProcessedTransaction.deserializeBinary(bytes);
  const env = procesada.getTransactionenvelope();
  const payload = common.Payload.deserializeBinary(env.getPayload_asU8());
  const ch = common.ChannelHeader.deserializeBinary(payload.getHeader().getChannelHeader_asU8());
  const sh = common.SignatureHeader.deserializeBinary(payload.getHeader().getSignatureHeader_asU8());
  const tx = {
    txId: ch.getTxId(),
    fecha: ch.getTimestamp() ? ch.getTimestamp().toDate().toISOString() : null,
    creador: describirIdentidad(sh.getCreator_asU8()),
    codigoValidacion: nombreCodigoValidacion(procesada.getValidationcode()),
    chaincode: null,
    funcion: null,
    argumentos: [],
    endosantes: [],
  };
  if (ch.getType() === common.HeaderType.ENDORSER_TRANSACTION) {
    const t = peer.Transaction.deserializeBinary(payload.getData_asU8());
    const accion = t.getActionsList()[0].getPayload_asU8();
    const cap = peer.ChaincodeActionPayload.deserializeBinary(accion);
    const cpp = peer.ChaincodeProposalPayload.deserializeBinary(cap.getChaincodeProposalPayload_asU8());
    const spec = peer.ChaincodeInvocationSpec.deserializeBinary(cpp.getInput_asU8()).getChaincodeSpec();
    const args = spec.getInput().getArgsList_asU8().map((a) => utf8.decode(a));
    tx.chaincode = spec.getChaincodeId().getName();
    tx.funcion = args[0] ?? null;
    tx.argumentos = args.slice(1);
    tx.endosantes = endosantesDeAccion(accion);
  }
  return tx;
}

/** Decodifica common.BlockchainInfo (respuesta de qscc GetChainInfo). */
export function decodificarInfoCadena(bytes) {
  const info = common.BlockchainInfo.deserializeBinary(bytes);
  return {
    altura: Number(info.getHeight()),
    hashBloqueActual: hex(info.getCurrentblockhash_asU8()),
    hashBloqueAnterior: hex(info.getPreviousblockhash_asU8()),
  };
}
