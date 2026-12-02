/** Piezas pequeñas reutilizables: estado, hash, aviso de error, escrutinio. */
import { useState } from 'react';
import type { ErrorRespuesta } from '../api/cliente';
import type { Resultados } from '../api/tipos';
import type { Tono } from '../formato';

export function Estado({ tono, children }: { tono: Tono; children: React.ReactNode }) {
  return <span className={`estado estado-${tono}`}>{children}</span>;
}

/** Hash o txId en tipografía mono, abreviado, con botón para copiar el valor completo. */
export function Hash({ valor, largo = 12 }: { valor: string | null | undefined; largo?: number }) {
  const [copiado, setCopiado] = useState(false);
  if (!valor) return <span className="hash">—</span>;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1500);
    } catch {
      /* portapapeles no disponible */
    }
  };
  return (
    <span className="hash-grupo">
      <code className="hash" title={valor}>
        {valor.length > largo ? `${valor.slice(0, largo)}…` : valor}
      </code>
      <button type="button" className="boton-mini" onClick={copiar} aria-label={`Copiar ${valor}`}>
        {copiado ? 'Copiado' : 'Copiar'}
      </button>
    </span>
  );
}

export function AvisoError({ error, titulo }: { error: ErrorRespuesta | null; titulo?: string }) {
  if (!error) return null;
  return (
    <div className="aviso aviso-error" role="alert">
      {titulo && <strong>{titulo}</strong>}
      <p>
        {error.error.codigo !== 'API_NO_DISPONIBLE' && <code>{error.error.codigo}</code>} {error.error.mensaje}
      </p>
    </div>
  );
}

/** Acta de escrutinio: votos por opción, recalculados por el chaincode desde el ledger. */
export function Escrutinio({ resultados }: { resultados: Resultados }) {
  const maximo = Math.max(1, ...resultados.resultados.map((r) => r.votos));
  return (
    <div className="escrutinio">
      <ul>
        {resultados.resultados.map((r) => (
          <li key={r.candidatoId}>
            <span className="escrutinio-nombre">
              <span className="opcion-id">{r.candidatoId}</span> {r.nombre}
            </span>
            <span className="escrutinio-barra" aria-hidden="true">
              <span style={{ width: `${(100 * r.votos) / maximo}%` }} />
            </span>
            <span className="escrutinio-votos">{r.votos}</span>
          </li>
        ))}
      </ul>
      <p className="nota">
        {resultados.totalVotos} de {resultados.totalHabilitados} habilitados votaron ({resultados.participacion} %).
        Conteo calculado por el chaincode a partir de los votos guardados en el ledger.
      </p>
    </div>
  );
}
