'use strict';

/**
 * Utilidades del chaincode: errores con código, serialización determinista,
 * marca de tiempo de la transacción e identidad de quien firma.
 */

/** Códigos de rechazo. El backend los usa para clasificar cada error. */
const CODIGOS = Object.freeze({
  DATOS_INVALIDOS: 'DATOS_INVALIDOS',
  NO_ENCONTRADO: 'NO_ENCONTRADO',
  DUPLICADO: 'DUPLICADO',
  ESTADO_NO_PERMITIDO: 'ESTADO_NO_PERMITIDO',
  FUERA_DE_RANGO: 'FUERA_DE_RANGO',
  NO_HABILITADO: 'NO_HABILITADO',
  ACCESO_DENEGADO: 'ACCESO_DENEGADO',
});

/** Error de negocio: el mensaje lleva el prefijo "[CODIGO]". */
class ErrorNegocio extends Error {
  constructor(codigo, mensaje) {
    super(`[${codigo}] ${mensaje}`);
    this.name = 'ErrorNegocio';
    this.codigo = codigo;
  }
}

/** Ordena recursivamente las claves de un objeto. */
function ordenarClaves(valor) {
  if (Array.isArray(valor)) return valor.map(ordenarClaves);
  if (valor && typeof valor === 'object') {
    return Object.keys(valor).sort().reduce((acc, k) => {
      acc[k] = ordenarClaves(valor[k]);
      return acc;
    }, {});
  }
  return valor;
}

/**
 * JSON con claves ordenadas: todos los peers endosantes deben producir
 * exactamente los mismos bytes o sus endosos no coincidirán.
 */
function serializar(valor) {
  return JSON.stringify(ordenarClaves(valor));
}

function aBuffer(valor) {
  return Buffer.from(serializar(valor));
}

/**
 * Marca de tiempo de la transacción (la fija el cliente en la propuesta y es la
 * misma para todos los endosantes). Nunca se usa new Date(): cada peer
 * obtendría un valor distinto y los endosos no coincidirían.
 * @returns {number} milisegundos desde 1970
 */
function msTransaccion(ctx) {
  if (typeof ctx.stub.getDateTimestamp === 'function') {
    return ctx.stub.getDateTimestamp().getTime();
  }
  const ts = ctx.stub.getTxTimestamp();
  const seg = typeof ts.getSeconds === 'function' ? ts.getSeconds() : ts.seconds;
  const nanos = (typeof ts.getNanos === 'function' ? ts.getNanos() : ts.nanos) || 0;
  const s = seg && typeof seg === 'object' ? (seg.toNumber ? seg.toNumber() : Number(seg.low)) : Number(seg);
  return s * 1000 + Math.floor(nanos / 1e6);
}

/** Datos de la identidad que firmó la propuesta. */
function identidad(ctx) {
  const ci = ctx.clientIdentity;
  const id = ci.getID();
  const cn = (/CN=([^/:,]+)/.exec(id) || [])[1] || id;
  return {
    mspId: ci.getMSPID(),
    rol: ci.getAttributeValue('rol') || null,
    cn,
  };
}

/**
 * Control de acceso por atributos (ABAC): exige un MSP permitido y un valor
 * del atributo "rol" (incluido en el certificado X.509 por la Fabric CA).
 */
function exigirRol(ctx, funcion, rolRequerido, mspsPermitidos) {
  const quien = identidad(ctx);
  if (!mspsPermitidos.includes(quien.mspId) || quien.rol !== rolRequerido) {
    throw new ErrorNegocio(
      CODIGOS.ACCESO_DENEGADO,
      `La función ${funcion} requiere una identidad con rol '${rolRequerido}' de ${mspsPermitidos.join(' o ')}. ` +
        `La propuesta fue firmada por '${quien.cn}' de ${quien.mspId} con rol '${quien.rol || 'sin rol'}'.`,
    );
  }
  return quien;
}

/** Lee todos los valores de un iterador de estado y lo cierra. */
async function leerIterador(iterador) {
  const valores = [];
  try {
    let r = await iterador.next();
    while (!r.done) {
      if (r.value && r.value.value && r.value.value.length > 0) {
        valores.push(JSON.parse(Buffer.from(r.value.value).toString('utf8')));
      }
      r = await iterador.next();
    }
  } finally {
    await iterador.close();
  }
  return valores;
}

module.exports = {
  CODIGOS,
  ErrorNegocio,
  serializar,
  aBuffer,
  msTransaccion,
  identidad,
  exigirRol,
  leerIterador,
};
