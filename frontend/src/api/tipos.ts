/** Tipos de las respuestas de la API (backend/src/controladores). */

export type EstadoOperacion =
  | 'RECIBIDA'
  | 'PROPUESTA_CREADA'
  | 'ENDOSADA'
  | 'ENVIADA_ORDENAMIENTO'
  | 'CONFIRMADA'
  | 'RECHAZADA_ENDOSO'
  | 'INVALIDADA_EN_COMMIT'
  | 'ERROR_COMUNICACION'
  | 'RECHAZADA_APLICACION';

export type TipoOperacion = 'CREAR_ELECCION' | 'REGISTRAR_PADRON' | 'EMITIR_VOTO';

export interface EventoOperacion {
  etapa: EstadoOperacion;
  detalle: string | null;
  ocurrido_en: string;
}

export interface Operacion {
  id: string;
  tipo: TipoOperacion;
  funcion_chaincode: string;
  canal: string;
  chaincode: string;
  eleccion_id: string | null;
  usuario_id: number | null;
  usuario: string | null;
  identidad_fabric: string;
  msp_id: string;
  solicitud: Record<string, unknown>;
  estado: EstadoOperacion;
  tx_id: string | null;
  bloque: number | null;
  codigo_validacion: string | null;
  endosantes: string[] | null;
  resultado: unknown;
  codigo_error: string | null;
  mensaje_error: string | null;
  duracion_ms: number | null;
  creado_en: string;
  actualizado_en: string;
  eventos?: EventoOperacion[];
}

export interface Candidato {
  id: string;
  nombre: string;
}

export type EstadoEleccion = 'PROGRAMADA' | 'ABIERTA' | 'CERRADA';

export interface Eleccion {
  id: string;
  titulo: string;
  candidatos: Candidato[];
  fechaInicio: string;
  fechaTermino: string;
  metadatosHash: string;
  totalHabilitados: number;
  creadaPor: { mspId: string; cn: string };
  creadaEn: string;
  txCreacion: string;
  estado: EstadoEleccion;
  descripcion: string | null;
  metadatos: { titulo: string; descripcion: string; candidatos: { id: string; nombre: string; descripcion: string }[] } | null;
  integridadMetadatos: 'VERIFICADA' | 'ALTERADA' | 'SIN_METADATOS';
  bloqueCreacion: number | null;
}

export interface Resultados {
  eleccionId: string;
  titulo: string;
  estado: EstadoEleccion;
  totalHabilitados: number;
  totalVotos: number;
  participacion: number;
  resultados: { candidatoId: string; nombre: string; votos: number }[];
}

export interface Comprobante {
  eleccionId: string;
  marca: string;
  candidatoId: string;
  txId: string;
  bloque: number;
  emitidoEn: string | null;
}

export interface Verificacion {
  tipoComprobante: 'MARCA' | 'TRANSACCION';
  esVoto: boolean;
  eleccionId?: string;
  marca?: string;
  enPadron?: boolean;
  registrado?: boolean;
  txId?: string | null;
  emitidoEn?: string | null;
  candidatoId?: string | null;
  candidatoEnTransaccion?: string;
  transaccion?: {
    txId: string;
    bloque: number;
    codigoValidacion: string;
    fecha: string | null;
    funcion: string | null;
    creador: string;
    endosantes: string[];
  };
}

export interface Usuario {
  id: number;
  usuario: string;
  nombre: string;
  rolApp: 'comite' | 'observador';
  identidad: string;
  mspId: string | null;
  identidadDescripcion: string | null;
}

export interface PeerEstado {
  alias: string;
  host: string;
  puerto: number;
  org: string;
  mspId: string;
  rol: string;
  disponible: boolean;
  altura?: number;
  hashBloqueActual?: string;
  error?: string;
}

export interface EstadoRed {
  canal: string;
  chaincode: string;
  politicaEndoso: string;
  consenso: string;
  altura: number | null;
  sincronizados: boolean;
  peers: PeerEstado[];
  orderers: { host: string; puerto: number; mspId: string }[];
}

export interface Identidad {
  mspId: string;
  cn: string | null;
  nodo: string | null;
}

export interface TransaccionBloque {
  indice: number;
  txId: string | null;
  tipo: string;
  fecha: string | null;
  creador: Identidad;
  codigoValidacion: string | null;
  chaincode: string | null;
  funcion: string | null;
  endosantes: Identidad[];
}

export interface Bloque {
  numero: number;
  hashAnterior: string;
  hashDatos: string;
  hashDatosCalculado: string;
  datosIntegros: boolean;
  hashCabecera: string;
  cantidadTransacciones: number;
  transacciones: TransaccionBloque[];
  enlace: { hashCabeceraAnterior: string; verificado: boolean } | null;
}

export interface ResumenBloque {
  numero: number;
  hashCabecera: string;
  cantidadTransacciones: number;
  transacciones: {
    txId: string | null;
    tipo: string;
    chaincode: string | null;
    funcion: string | null;
    codigoValidacion: string | null;
    fecha: string | null;
    creador: string;
    endosantes: string[];
  }[];
}

export interface ErrorApi {
  codigo: string;
  mensaje: string;
  etapa?: string;
  tipo?: string;
  detalles?: { campo: string; mensaje: string }[];
}
