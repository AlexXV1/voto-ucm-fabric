import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { status as StatusCode } from '@grpc/grpc-js';
import { clasificarError, estadoHttpPara } from '../../src/fabric/errores.js';

/** Error con la misma forma que EndorseError del Fabric Gateway. */
function errorEndoso(mensajePeer) {
  const e = new Error('10 ABORTED: failed to endorse transaction, see attached details for more info');
  e.code = StatusCode.ABORTED;
  e.details = [{ address: 'peer0.comite.example.com:7051', mspId: 'ComiteMSP', message: `chaincode response 500, ${mensajePeer}` }];
  return e;
}

describe('Clasificación de errores del Gateway', () => {
  it('extrae código y mensaje del chaincode desde los detalles del endoso', () => {
    const c = clasificarError(errorEndoso('[DUPLICADO] Esta credencial ya fue utilizada'));
    assert.equal(c.tipo, 'NEGOCIO');
    assert.equal(c.codigo, 'DUPLICADO');
    assert.equal(c.mensaje, 'Esta credencial ya fue utilizada');
    assert.equal(c.detalles[0].mspId, 'ComiteMSP');
  });

  it('reconoce el rechazo por permisos', () => {
    const c = clasificarError(errorEndoso("[ACCESO_DENEGADO] La función CrearEleccion requiere una identidad con rol 'comite'"));
    assert.equal(c.codigo, 'ACCESO_DENEGADO');
    assert.equal(estadoHttpPara(c.tipo, c.codigo), 403);
  });

  it('extrae el código también desde el mensaje principal (evaluate)', () => {
    const e = new Error('10 ABORTED: evaluate call to endorser returned error: chaincode response 500, [NO_ENCONTRADO] La elección X no existe');
    const c = clasificarError(e);
    assert.equal(c.codigo, 'NO_ENCONTRADO');
    assert.equal(estadoHttpPara(c.tipo, c.codigo), 404);
  });

  it('distingue fallas de comunicación', () => {
    const e = Object.assign(new Error('14 UNAVAILABLE: No connection established'), { code: StatusCode.UNAVAILABLE });
    const c = clasificarError(e);
    assert.equal(c.tipo, 'COMUNICACION');
    assert.equal(estadoHttpPara(c.tipo, c.codigo), 503);
    const t = clasificarError(Object.assign(new Error('4 DEADLINE_EXCEEDED'), { code: StatusCode.DEADLINE_EXCEEDED }));
    assert.equal(t.codigo, 'TIEMPO_AGOTADO');
  });

  it('mapea códigos de negocio a estados HTTP', () => {
    assert.equal(estadoHttpPara('NEGOCIO', 'DUPLICADO'), 409);
    assert.equal(estadoHttpPara('NEGOCIO', 'ESTADO_NO_PERMITIDO'), 409);
    assert.equal(estadoHttpPara('NEGOCIO', 'FUERA_DE_RANGO'), 422);
    assert.equal(estadoHttpPara('NEGOCIO', 'NO_HABILITADO'), 403);
    assert.equal(estadoHttpPara('VALIDACION', 'MVCC_READ_CONFLICT'), 409);
  });
});
