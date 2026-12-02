/** Formatos de fecha, tiempo restante y nombres legibles. */
import type { EstadoEleccion, EstadoOperacion, TipoOperacion } from './api/tipos';

const fechaHora = new Intl.DateTimeFormat('es-CL', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
const hora = new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export const formatoFecha = (iso: string | null | undefined) => (iso ? fechaHora.format(new Date(iso)) : '—');
export const formatoHora = (iso: string | null | undefined) => (iso ? hora.format(new Date(iso)) : '—');

/** Hora con milisegundos, para ver la separación entre etapas de una transacción. */
export function formatoHoraFina(iso: string) {
  const d = new Date(iso);
  return `${hora.format(d)}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

export function tiempoRestante(isoDestino: string, ahora = Date.now()) {
  const s = Math.max(0, Math.round((new Date(isoDestino).getTime() - ahora) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export const hashCorto = (h: string | null | undefined, n = 10) => (h ? `${h.slice(0, n)}…` : '—');

export const NOMBRE_ESTADO_ELECCION: Record<EstadoEleccion, string> = {
  PROGRAMADA: 'Programada',
  ABIERTA: 'Abierta',
  CERRADA: 'Cerrada',
};

export const NOMBRE_ESTADO_OPERACION: Record<EstadoOperacion, string> = {
  RECIBIDA: 'Recibida',
  PROPUESTA_CREADA: 'Propuesta creada',
  ENDOSADA: 'Endosada',
  ENVIADA_ORDENAMIENTO: 'En ordenamiento',
  CONFIRMADA: 'Confirmada',
  RECHAZADA_ENDOSO: 'Rechazada por el chaincode',
  INVALIDADA_EN_COMMIT: 'Invalidada en el commit',
  ERROR_COMUNICACION: 'Error de comunicación',
  RECHAZADA_APLICACION: 'Rechazada por la aplicación',
};

export const NOMBRE_TIPO: Record<TipoOperacion, string> = {
  CREAR_ELECCION: 'Crear elección',
  REGISTRAR_PADRON: 'Registrar padrón',
  EMITIR_VOTO: 'Emitir voto',
};

export const NOMBRE_ORG: Record<string, string> = {
  ComiteMSP: 'Comité Electoral',
  UniversidadMSP: 'Secretaría General',
  ObservadoresMSP: 'Observadores',
  OrdererMSP: 'Ordenamiento',
};

export type Tono = 'sellado' | 'rechazo' | 'espera' | 'neutro';

export function tonoOperacion(e: EstadoOperacion): Tono {
  if (e === 'CONFIRMADA') return 'sellado';
  if (e === 'RECHAZADA_ENDOSO' || e === 'INVALIDADA_EN_COMMIT' || e === 'RECHAZADA_APLICACION' || e === 'ERROR_COMUNICACION') return 'rechazo';
  return 'espera';
}

export function tonoEleccion(e: EstadoEleccion): Tono {
  if (e === 'ABIERTA') return 'sellado';
  if (e === 'PROGRAMADA') return 'espera';
  return 'neutro';
}
