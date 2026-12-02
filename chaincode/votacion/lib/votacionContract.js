'use strict';

/**
 * Chaincode "votacion" — reglas de la elección estudiantil UCM.
 *
 * Traducción a Hyperledger Fabric de los contratos del Avance 2:
 *   VotingFactory.crearEleccion   → CrearEleccion
 *   VotingFactory.obtenerElecciones → ListarElecciones
 *   Election.registrarVotantes    → RegistrarVotantes
 *   Election.emitirVoto           → EmitirVoto
 *   Election.consultarResultados  → ConsultarResultados
 *   Election.marcaUtilizada       → VerificarVoto
 *
 * World state (claves compuestas):
 *   eleccion~{id}                    → parámetros fijos de la elección
 *   padron~{eleccionId}~{credencial} → compromiso anónimo de un votante habilitado
 *   voto~{eleccionId}~{credencial}   → voto emitido (marca de uso única → opción)
 *
 * Todas las funciones que rechazan lanzan "[CODIGO] mensaje".
 */

const { Contract } = require('fabric-contract-api');
const {
  CODIGOS,
  ErrorNegocio,
  aBuffer,
  msTransaccion,
  exigirRol,
  leerIterador,
} = require('./utilidades');

const MSP_COMITE = 'ComiteMSP';
const ROL_COMITE = 'comite';
const ROL_MESA = 'mesa';

const LIMITES = Object.freeze({
  MIN_CANDIDATOS: 2,
  MAX_CANDIDATOS: 10, // Avance 2: "un máximo de diez opciones"
  MAX_DURACION_HORAS: 72, // Avance 2: "votación … durante uno a tres días"
  MAX_COMPROMISOS_POR_TX: 500,
});

const RE_ID_ELECCION = /^[A-Z0-9][A-Z0-9-]{2,39}$/;
const RE_ID_CANDIDATO = /^[A-Z0-9][A-Z0-9-]{0,9}$/;
const RE_HASH = /^[0-9a-f]{64}$/;

const ESTADOS = Object.freeze({ PROGRAMADA: 'PROGRAMADA', ABIERTA: 'ABIERTA', CERRADA: 'CERRADA' });

const TIPO = Object.freeze({ ELECCION: 'eleccion', PADRON: 'padron', VOTO: 'voto' });

class VotacionContract extends Contract {
  constructor() {
    super('VotacionContract');
  }

  // ===========================================================================
  //  Funciones auxiliares (prefijo "_": Fabric no las expone como transacciones)
  // ===========================================================================

  _claveEleccion(ctx, id) {
    return ctx.stub.createCompositeKey(TIPO.ELECCION, [id]);
  }

  _clavePadron(ctx, eleccionId, credencial) {
    return ctx.stub.createCompositeKey(TIPO.PADRON, [eleccionId, credencial]);
  }

  _claveVoto(ctx, eleccionId, credencial) {
    return ctx.stub.createCompositeKey(TIPO.VOTO, [eleccionId, credencial]);
  }

  async _leer(ctx, clave) {
    const bytes = await ctx.stub.getState(clave);
    if (!bytes || bytes.length === 0) return null;
    return JSON.parse(Buffer.from(bytes).toString('utf8'));
  }

  async _obtenerEleccion(ctx, id) {
    if (typeof id !== 'string' || !RE_ID_ELECCION.test(id)) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, `Identificador de elección inválido: '${id}'.`);
    }
    const eleccion = await this._leer(ctx, this._claveEleccion(ctx, id));
    if (!eleccion) {
      throw new ErrorNegocio(CODIGOS.NO_ENCONTRADO, `La elección '${id}' no existe en el ledger.`);
    }
    return eleccion;
  }

  /** Estado derivado de las fechas y de la marca de tiempo de la transacción. */
  _estado(eleccion, ahoraMs) {
    if (ahoraMs < Date.parse(eleccion.fechaInicio)) return ESTADOS.PROGRAMADA;
    if (ahoraMs < Date.parse(eleccion.fechaTermino)) return ESTADOS.ABIERTA;
    return ESTADOS.CERRADA;
  }

  _conEstado(eleccion, ahoraMs) {
    return { ...eleccion, estado: this._estado(eleccion, ahoraMs) };
  }

  _parsearJSON(texto, nombre) {
    try {
      return JSON.parse(texto);
    } catch (e) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, `${nombre} no es un JSON válido.`);
    }
  }

  _parsearFecha(texto, nombre) {
    const ms = typeof texto === 'string' ? Date.parse(texto) : NaN;
    if (Number.isNaN(ms)) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, `${nombre} no es una fecha ISO 8601 válida: '${texto}'.`);
    }
    return ms;
  }

  _validarCandidatos(candidatos) {
    if (!Array.isArray(candidatos)) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, 'Los candidatos deben enviarse como una lista JSON.');
    }
    if (candidatos.length < LIMITES.MIN_CANDIDATOS || candidatos.length > LIMITES.MAX_CANDIDATOS) {
      throw new ErrorNegocio(
        CODIGOS.FUERA_DE_RANGO,
        `Una elección debe tener entre ${LIMITES.MIN_CANDIDATOS} y ${LIMITES.MAX_CANDIDATOS} opciones; se recibieron ${candidatos.length}.`,
      );
    }
    const vistos = new Set();
    return candidatos.map((c, i) => {
      const id = c && typeof c.id === 'string' ? c.id.trim() : '';
      const nombre = c && typeof c.nombre === 'string' ? c.nombre.trim() : '';
      if (!RE_ID_CANDIDATO.test(id)) {
        throw new ErrorNegocio(
          CODIGOS.DATOS_INVALIDOS,
          `La opción #${i + 1} tiene un id inválido ('${id}'): use mayúsculas, números o guiones (máx. 10).`,
        );
      }
      if (nombre.length < 1 || nombre.length > 80) {
        throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, `La opción '${id}' debe tener un nombre de 1 a 80 caracteres.`);
      }
      if (vistos.has(id)) {
        throw new ErrorNegocio(CODIGOS.DUPLICADO, `La opción '${id}' está repetida.`);
      }
      vistos.add(id);
      return { id, nombre };
    });
  }

  // ===========================================================================
  //  Transacciones de escritura (submit)
  // ===========================================================================

  /**
   * Crea una elección con reglas fijas (fechas y opciones no se pueden cambiar).
   * Solo una identidad con rol "comite" de ComiteMSP.
   */
  async CrearEleccion(ctx, id, titulo, candidatosJSON, fechaInicio, fechaTermino, metadatosHash) {
    const quien = exigirRol(ctx, 'CrearEleccion', ROL_COMITE, [MSP_COMITE]);
    const ahora = msTransaccion(ctx);

    if (typeof id !== 'string' || !RE_ID_ELECCION.test(id)) {
      throw new ErrorNegocio(
        CODIGOS.DATOS_INVALIDOS,
        `Identificador de elección inválido: '${id}'. Use 3 a 40 caracteres en mayúsculas, números o guiones.`,
      );
    }
    if (await this._leer(ctx, this._claveEleccion(ctx, id))) {
      throw new ErrorNegocio(CODIGOS.DUPLICADO, `Ya existe una elección con el identificador '${id}'.`);
    }
    const tituloLimpio = typeof titulo === 'string' ? titulo.trim() : '';
    if (tituloLimpio.length < 5 || tituloLimpio.length > 120) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, 'El título debe tener entre 5 y 120 caracteres.');
    }
    const candidatos = this._validarCandidatos(this._parsearJSON(candidatosJSON, 'candidatos'));

    const inicio = this._parsearFecha(fechaInicio, 'fechaInicio');
    const termino = this._parsearFecha(fechaTermino, 'fechaTermino');
    if (inicio <= ahora) {
      throw new ErrorNegocio(
        CODIGOS.FUERA_DE_RANGO,
        `La fecha de inicio (${new Date(inicio).toISOString()}) debe ser posterior al momento de la transacción (${new Date(ahora).toISOString()}).`,
      );
    }
    if (termino <= inicio) {
      throw new ErrorNegocio(CODIGOS.FUERA_DE_RANGO, 'La fecha de término debe ser posterior a la fecha de inicio.');
    }
    const horas = (termino - inicio) / 3600000;
    if (horas > LIMITES.MAX_DURACION_HORAS) {
      throw new ErrorNegocio(
        CODIGOS.FUERA_DE_RANGO,
        `La votación puede durar como máximo ${LIMITES.MAX_DURACION_HORAS} horas; se solicitaron ${horas.toFixed(1)}.`,
      );
    }
    if (typeof metadatosHash !== 'string' || !RE_HASH.test(metadatosHash)) {
      throw new ErrorNegocio(
        CODIGOS.DATOS_INVALIDOS,
        'metadatosHash debe ser un hash SHA-256 en hexadecimal (64 caracteres en minúscula).',
      );
    }

    const eleccion = {
      docType: TIPO.ELECCION,
      id,
      titulo: tituloLimpio,
      candidatos,
      fechaInicio: new Date(inicio).toISOString(),
      fechaTermino: new Date(termino).toISOString(),
      metadatosHash,
      totalHabilitados: 0,
      creadaPor: { mspId: quien.mspId, cn: quien.cn },
      creadaEn: new Date(ahora).toISOString(),
      txCreacion: ctx.stub.getTxID(),
    };
    await ctx.stub.putState(this._claveEleccion(ctx, id), aBuffer(eleccion));
    ctx.stub.setEvent(
      'EleccionCreada',
      aBuffer({
        eleccionId: id,
        fechaInicio: eleccion.fechaInicio,
        fechaTermino: eleccion.fechaTermino,
        metadatosHash,
        opciones: candidatos.length,
      }),
    );
    return JSON.stringify(this._conEstado(eleccion, ahora));
  }

  /**
   * Carga compromisos anónimos del padrón (hash de 64 hex por votante).
   * Solo el comité y solo antes del inicio de la votación.
   */
  async RegistrarVotantes(ctx, eleccionId, compromisosJSON) {
    exigirRol(ctx, 'RegistrarVotantes', ROL_COMITE, [MSP_COMITE]);
    const ahora = msTransaccion(ctx);
    const eleccion = await this._obtenerEleccion(ctx, eleccionId);

    const estado = this._estado(eleccion, ahora);
    if (estado !== ESTADOS.PROGRAMADA) {
      throw new ErrorNegocio(
        CODIGOS.ESTADO_NO_PERMITIDO,
        `El padrón solo puede cargarse antes del inicio de la votación (${eleccion.fechaInicio}). Estado actual de '${eleccionId}': ${estado}.`,
      );
    }

    const compromisos = this._parsearJSON(compromisosJSON, 'compromisos');
    if (!Array.isArray(compromisos) || compromisos.length < 1 || compromisos.length > LIMITES.MAX_COMPROMISOS_POR_TX) {
      throw new ErrorNegocio(
        CODIGOS.FUERA_DE_RANGO,
        `Cada transacción debe registrar entre 1 y ${LIMITES.MAX_COMPROMISOS_POR_TX} compromisos.`,
      );
    }
    const vistos = new Set();
    for (const [i, c] of compromisos.entries()) {
      if (typeof c !== 'string' || !RE_HASH.test(c)) {
        throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, `El compromiso #${i + 1} no es un hash hexadecimal de 64 caracteres.`);
      }
      if (vistos.has(c)) {
        throw new ErrorNegocio(CODIGOS.DUPLICADO, `El compromiso #${i + 1} está repetido en la solicitud.`);
      }
      vistos.add(c);
      if (await this._leer(ctx, this._clavePadron(ctx, eleccionId, c))) {
        throw new ErrorNegocio(
          CODIGOS.DUPLICADO,
          `El compromiso ${c.slice(0, 12)}… ya está registrado en el padrón de '${eleccionId}'.`,
        );
      }
    }

    const txId = ctx.stub.getTxID();
    for (const c of compromisos) {
      await ctx.stub.putState(
        this._clavePadron(ctx, eleccionId, c),
        aBuffer({ docType: TIPO.PADRON, eleccionId, credencial: c, usada: false, txRegistro: txId, txVoto: null }),
      );
    }
    eleccion.totalHabilitados += compromisos.length;
    await ctx.stub.putState(this._claveEleccion(ctx, eleccionId), aBuffer(eleccion));

    const resumen = { eleccionId, agregados: compromisos.length, totalHabilitados: eleccion.totalHabilitados };
    ctx.stub.setEvent('VotantesRegistrados', aBuffer(resumen));
    return JSON.stringify(resumen);
  }

  /**
   * Registra un voto. La credencial actúa como marca de uso única (nullifier):
   * debe estar en el padrón y no haber sido usada antes.
   * Solo la identidad de la mesa digital (rol "mesa" de ComiteMSP).
   */
  async EmitirVoto(ctx, eleccionId, credencial, candidatoId) {
    exigirRol(ctx, 'EmitirVoto', ROL_MESA, [MSP_COMITE]);
    const ahora = msTransaccion(ctx);
    const eleccion = await this._obtenerEleccion(ctx, eleccionId);

    const estado = this._estado(eleccion, ahora);
    if (estado === ESTADOS.PROGRAMADA) {
      throw new ErrorNegocio(
        CODIGOS.ESTADO_NO_PERMITIDO,
        `La votación de '${eleccionId}' aún no comienza: abre el ${eleccion.fechaInicio}.`,
      );
    }
    if (estado === ESTADOS.CERRADA) {
      throw new ErrorNegocio(
        CODIGOS.ESTADO_NO_PERMITIDO,
        `La votación de '${eleccionId}' cerró el ${eleccion.fechaTermino}; no se aceptan más votos.`,
      );
    }
    if (!eleccion.candidatos.some((c) => c.id === candidatoId)) {
      throw new ErrorNegocio(
        CODIGOS.FUERA_DE_RANGO,
        `La opción '${candidatoId}' no existe en la elección '${eleccionId}'. Opciones válidas: ${eleccion.candidatos
          .map((c) => c.id)
          .join(', ')}.`,
      );
    }
    if (typeof credencial !== 'string' || !RE_HASH.test(credencial)) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, 'La credencial debe ser un hash hexadecimal de 64 caracteres.');
    }

    const clavePadron = this._clavePadron(ctx, eleccionId, credencial);
    const padron = await this._leer(ctx, clavePadron);
    if (!padron) {
      throw new ErrorNegocio(
        CODIGOS.NO_HABILITADO,
        `La credencial ${credencial.slice(0, 12)}… no pertenece al padrón de '${eleccionId}'.`,
      );
    }
    if (padron.usada) {
      throw new ErrorNegocio(
        CODIGOS.DUPLICADO,
        `Esta credencial ya fue utilizada: el voto quedó registrado en la transacción ${padron.txVoto}. No se permite votar dos veces.`,
      );
    }

    const txId = ctx.stub.getTxID();
    const emitidoEn = new Date(ahora).toISOString();
    await ctx.stub.putState(clavePadron, aBuffer({ ...padron, usada: true, txVoto: txId }));
    const voto = { docType: TIPO.VOTO, eleccionId, marca: credencial, candidatoId, txId, emitidoEn };
    await ctx.stub.putState(this._claveVoto(ctx, eleccionId, credencial), aBuffer(voto));
    ctx.stub.setEvent('VotoEmitido', aBuffer({ eleccionId, marca: credencial, candidatoId }));
    return JSON.stringify(voto);
  }

  // ===========================================================================
  //  Consultas (evaluate): las responde un solo peer, no generan bloques
  // ===========================================================================

  async ConsultarEleccion(ctx, id) {
    const eleccion = await this._obtenerEleccion(ctx, id);
    return JSON.stringify(this._conEstado(eleccion, msTransaccion(ctx)));
  }

  async ListarElecciones(ctx) {
    const ahora = msTransaccion(ctx);
    const elecciones = await leerIterador(await ctx.stub.getStateByPartialCompositeKey(TIPO.ELECCION, []));
    elecciones.sort((a, b) => b.fechaInicio.localeCompare(a.fechaInicio));
    return JSON.stringify(elecciones.map((e) => this._conEstado(e, ahora)));
  }

  /** Escrutinio recalculado desde los votos guardados en el ledger. */
  async ConsultarResultados(ctx, eleccionId) {
    const ahora = msTransaccion(ctx);
    const eleccion = await this._obtenerEleccion(ctx, eleccionId);
    const votos = await leerIterador(await ctx.stub.getStateByPartialCompositeKey(TIPO.VOTO, [eleccionId]));

    const conteo = new Map(eleccion.candidatos.map((c) => [c.id, 0]));
    for (const v of votos) conteo.set(v.candidatoId, (conteo.get(v.candidatoId) || 0) + 1);

    const totalVotos = votos.length;
    return JSON.stringify({
      eleccionId,
      titulo: eleccion.titulo,
      estado: this._estado(eleccion, ahora),
      totalHabilitados: eleccion.totalHabilitados,
      totalVotos,
      participacion: eleccion.totalHabilitados ? Number(((100 * totalVotos) / eleccion.totalHabilitados).toFixed(2)) : 0,
      resultados: eleccion.candidatos.map((c) => ({ candidatoId: c.id, nombre: c.nombre, votos: conteo.get(c.id) })),
    });
  }

  /** Permite al votante comprobar con su comprobante que su voto quedó en el ledger. */
  async VerificarVoto(ctx, eleccionId, credencial) {
    await this._obtenerEleccion(ctx, eleccionId);
    if (typeof credencial !== 'string' || !RE_HASH.test(credencial)) {
      throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, 'La marca a verificar debe ser un hash hexadecimal de 64 caracteres.');
    }
    const padron = await this._leer(ctx, this._clavePadron(ctx, eleccionId, credencial));
    const voto = await this._leer(ctx, this._claveVoto(ctx, eleccionId, credencial));
    return JSON.stringify({
      eleccionId,
      marca: credencial,
      enPadron: Boolean(padron),
      registrado: Boolean(voto),
      txId: voto ? voto.txId : null,
      emitidoEn: voto ? voto.emitidoEn : null,
      candidatoId: voto ? voto.candidatoId : null,
    });
  }

  /** Respuesta explicativa cuando se invoca una función inexistente. */
  async unknownTransaction(ctx) {
    const { fcn } = ctx.stub.getFunctionAndParameters();
    throw new ErrorNegocio(CODIGOS.DATOS_INVALIDOS, `La función '${fcn}' no existe en el chaincode votacion.`);
  }
}

module.exports = VotacionContract;
module.exports.LIMITES = LIMITES;
module.exports.ESTADOS = ESTADOS;
