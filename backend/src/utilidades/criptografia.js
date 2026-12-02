/**
 * Criptografía de la aplicación:
 *  - credencial anónima del votante (HMAC-SHA256): reemplaza el compromiso + ZK del Avance 2
 *  - hash SHA-256 de los metadatos de la elección (reemplaza el CID de IPFS)
 */
import crypto from 'node:crypto';

/**
 * credencial = HMAC-SHA256(clave, "<eleccionId>:<RUT>") en hexadecimal.
 * Es determinista (el mismo estudiante obtiene la misma credencial en la misma
 * elección, lo que permite al chaincode detectar el doble voto) y no revela el
 * RUT a quien no conoce la clave.
 */
export function credencialVotante(clave, eleccionId, rut) {
  return crypto.createHmac('sha256', clave).update(`${eleccionId}:${rut}`).digest('hex');
}

/** JSON con claves ordenadas: el mismo contenido siempre produce el mismo hash. */
export function jsonCanonico(valor) {
  const ordenar = (v) => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === 'object') {
      return Object.keys(v)
        .sort()
        .reduce((acc, k) => ({ ...acc, [k]: ordenar(v[k]) }), {});
    }
    return v;
  };
  return JSON.stringify(ordenar(valor));
}

export function sha256Hex(texto) {
  return crypto.createHash('sha256').update(texto).digest('hex');
}

export function hashMetadatos(metadatos) {
  return sha256Hex(jsonCanonico(metadatos));
}
