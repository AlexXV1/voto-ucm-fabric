/**
 * Recorrido de una transacción: los 6 pasos de la pauta (criterio 2), construidos
 * con los eventos reales que el backend guardó en PostgreSQL para esta operación.
 */
import type { EstadoOperacion, EventoOperacion, Operacion } from '../api/tipos';
import { NOMBRE_ESTADO_OPERACION, NOMBRE_ORG, formatoHoraFina, hashCorto } from '../formato';

type Situacion = 'hecho' | 'fallido' | 'omitido' | 'pendiente';

interface Paso {
  titulo: string;
  situacion: Situacion;
  hora?: string;
  texto: string;
  sellos?: boolean;
}

const ORGS_ENDOSANTES = ['ComiteMSP', 'UniversidadMSP', 'ObservadoresMSP'] as const;
const SIGLA: Record<string, string> = { ComiteMSP: 'CE', UniversidadMSP: 'SG', ObservadoresMSP: 'OB' };
const FINALES: EstadoOperacion[] = ['CONFIRMADA', 'RECHAZADA_ENDOSO', 'INVALIDADA_EN_COMMIT', 'ERROR_COMUNICACION', 'RECHAZADA_APLICACION'];

function construirPasos(op: Operacion): Paso[] {
  const ev = new Map<EstadoOperacion, EventoOperacion>();
  for (const e of op.eventos ?? []) ev.set(e.etapa, e);
  const final = FINALES.includes(op.estado) ? ev.get(op.estado) : undefined;
  const fallo = op.codigo_error ? `[${op.codigo_error}] ${op.mensaje_error ?? ''}` : (op.mensaje_error ?? '');

  // ¿En qué paso se detuvo? 1 = envío, 2 = endoso, 3 = orden, 4 = validación
  let detenidoEn = 99;
  if (op.estado === 'RECHAZADA_APLICACION') detenidoEn = 1;
  else if (op.estado === 'RECHAZADA_ENDOSO') detenidoEn = 2;
  else if (op.estado === 'INVALIDADA_EN_COMMIT') detenidoEn = 4;
  else if (op.estado === 'ERROR_COMUNICACION') {
    detenidoEn = ev.has('ENVIADA_ORDENAMIENTO') ? 4 : ev.has('ENDOSADA') ? 3 : ev.has('PROPUESTA_CREADA') ? 2 : 1;
  }
  const situacion = (indice: number, etapa: EstadoOperacion): Situacion => {
    if (ev.has(etapa) && indice !== detenidoEn) return 'hecho';
    if (indice === detenidoEn) return 'fallido';
    if (indice > detenidoEn) return 'omitido';
    return 'pendiente';
  };

  return [
    {
      titulo: 'Registro en la base de datos',
      situacion: ev.has('RECIBIDA') ? 'hecho' : 'pendiente',
      hora: ev.get('RECIBIDA')?.ocurrido_en,
      texto: `La aplicación guarda la operación en PostgreSQL antes de enviarla.`,
    },
    {
      titulo: 'Envío por Fabric Gateway',
      situacion: situacion(1, 'PROPUESTA_CREADA'),
      hora: ev.get('PROPUESTA_CREADA')?.ocurrido_en,
      texto:
        detenidoEn === 1
          ? fallo || 'No se envió a la red.'
          : `${op.funcion_chaincode} firmada por ${op.identidad_fabric} (${op.msp_id}). txId ${hashCorto(op.tx_id, 12)}`,
    },
    {
      titulo: 'Endoso',
      situacion: situacion(2, 'ENDOSADA'),
      hora: ev.get('ENDOSADA')?.ocurrido_en,
      texto:
        detenidoEn === 2
          ? fallo
          : detenidoEn < 2
            ? 'No ocurrió.'
            : 'Los peers ejecutan el chaincode y firman. La política exige 2 de 3 organizaciones.',
      sellos: detenidoEn > 2,
    },
    {
      titulo: 'Ordenamiento Raft',
      situacion: situacion(3, 'ENVIADA_ORDENAMIENTO'),
      hora: ev.get('ENVIADA_ORDENAMIENTO')?.ocurrido_en,
      texto:
        detenidoEn === 3 ? fallo : detenidoEn < 3 ? 'No ocurrió: sin endoso no hay nada que ordenar.' : 'El líder Raft agrupa la transacción en un bloque y lo replica.',
    },
    {
      titulo: 'Validación y commit',
      situacion: situacion(4, 'CONFIRMADA'),
      hora: ev.get('CONFIRMADA')?.ocurrido_en ?? (detenidoEn === 4 ? final?.ocurrido_en : undefined),
      texto:
        op.estado === 'CONFIRMADA'
          ? `Bloque ${op.bloque}: los peers verifican endosos y versiones y la marcan ${op.codigo_validacion}.`
          : detenidoEn === 4
            ? `${op.bloque != null ? `Bloque ${op.bloque}: ` : ''}${fallo}`
            : 'No ocurrió.',
    },
    {
      titulo: 'Respuesta registrada',
      situacion: final ? 'hecho' : 'pendiente',
      hora: final?.ocurrido_en,
      texto: final ? `Estado final en PostgreSQL: ${NOMBRE_ESTADO_OPERACION[op.estado]}.` : 'Esperando la respuesta de la red.',
    },
  ];
}

function Sellos({ endosantes }: { endosantes: string[] }) {
  return (
    <ul className="sellos" aria-label="Organizaciones">
      {ORGS_ENDOSANTES.map((msp) => {
        const firmo = endosantes.includes(msp);
        return (
          <li key={msp} className={firmo ? 'sello sello-firmado' : 'sello'}>
            <span className="sello-marca" aria-hidden="true">
              {SIGLA[msp]}
            </span>
            <span className="sello-nombre">
              {NOMBRE_ORG[msp]}
              <small>{firmo ? 'endosó' : 'solo validó'}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function Recorrido({ operacion }: { operacion: Operacion }) {
  const pasos = construirPasos(operacion);
  return (
    <ol className="recorrido" aria-label="Recorrido de la transacción">
      {pasos.map((p, i) => (
        <li key={p.titulo} className={`paso paso-${p.situacion}`}>
          <span className="paso-numero" aria-hidden="true">
            {p.situacion === 'fallido' ? '✕' : p.situacion === 'omitido' ? '–' : i + 1}
          </span>
          <div className="paso-cuerpo">
            <h4>
              {p.titulo}
              <span className="sr-solo"> ({p.situacion})</span>
            </h4>
            {p.hora && <time dateTime={p.hora}>{formatoHoraFina(p.hora)}</time>}
            <p>{p.texto}</p>
            {p.sellos && <Sellos endosantes={operacion.endosantes ?? []} />}
          </div>
        </li>
      ))}
    </ol>
  );
}
