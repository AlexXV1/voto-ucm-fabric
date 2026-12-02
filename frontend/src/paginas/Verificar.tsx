/**
 * Verificación independiente de un voto. Acepta la marca de uso única del talón
 * (Avance 2: marcaUtilizada) o el ID de la transacción, que se busca directo en el ledger.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorRespuesta, pedir } from '../api/cliente';
import type { Eleccion, Verificacion } from '../api/tipos';
import { usePeticion } from '../api/usePeticion';
import { AvisoError, Estado, Hash } from '../componentes/piezas';
import { NOMBRE_ORG, formatoFecha } from '../formato';

function Veredicto({ v }: { v: Verificacion }) {
  const tx = v.transaccion;

  if (v.tipoComprobante === 'TRANSACCION' && !v.esVoto && tx) {
    return (
      <section className="veredicto" aria-live="polite">
        <h2>Esa transacción existe, pero no es un voto</h2>
        <p>
          Es una invocación de <code>{tx.funcion}</code> registrada en el bloque {tx.bloque} ({tx.codigoValidacion}).
        </p>
      </section>
    );
  }

  if (v.registrado && (!tx || tx.codigoValidacion === 'VALID')) {
    return (
      <section className="veredicto veredicto-si" aria-live="polite">
        <h2>El voto está registrado en el ledger</h2>
        <dl className="ficha">
          <dt>Elección</dt>
          <dd>{v.eleccionId}</dd>
          <dt>Opción registrada</dt>
          <dd>{v.candidatoId}</dd>
          <dt>Transacción</dt>
          <dd>
            <Hash valor={v.txId} largo={20} />
          </dd>
          {tx && (
            <>
              <dt>Bloque</dt>
              <dd>
                {tx.bloque} <Estado tono={tx.codigoValidacion === 'VALID' ? 'sellado' : 'rechazo'}>{tx.codigoValidacion}</Estado>
              </dd>
              <dt>Endosaron</dt>
              <dd>{tx.endosantes.map((m) => NOMBRE_ORG[m] ?? m).join(' y ')}</dd>
            </>
          )}
          <dt>Marca de uso única</dt>
          <dd>
            <Hash valor={v.marca} largo={20} />
          </dd>
          <dt>Fecha</dt>
          <dd>{formatoFecha(v.emitidoEn)}</dd>
        </dl>
        {v.tipoComprobante === 'TRANSACCION' && (
          <p className="nota">
            Se leyó la transacción directamente del ledger y se comprobó con el chaincode que su marca quedó usada.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="veredicto veredicto-no" aria-live="polite">
      <h2>No hay un voto válido con ese comprobante</h2>
      <p>
        {v.tipoComprobante === 'TRANSACCION'
          ? `La transacción existe (bloque ${tx?.bloque}, ${tx?.codigoValidacion}), pero no dejó un voto registrado: fue invalidada por la red.`
          : v.enPadron
            ? 'La marca pertenece al padrón, pero todavía no se ha usado para votar.'
            : 'La marca no pertenece al padrón de esta elección. Revise que la copió completa y que eligió la elección correcta.'}
      </p>
    </section>
  );
}

export function PaginaVerificar() {
  const [params] = useSearchParams();
  const inicial = params.get('comprobante') ?? params.get('marca') ?? '';
  const [eleccionId, setEleccionId] = useState(params.get('eleccion') ?? '');
  const [comprobante, setComprobante] = useState(inicial);
  const [resultado, setResultado] = useState<Verificacion | null>(null);
  const [error, setError] = useState<ErrorRespuesta | null>(null);
  const [consultando, setConsultando] = useState(false);
  const lista = usePeticion<{ elecciones: Eleccion[] }>('/elecciones');

  async function verificar(valor = comprobante) {
    setConsultando(true);
    setError(null);
    setResultado(null);
    try {
      const q = new URLSearchParams({ comprobante: valor.trim() });
      if (eleccionId) q.set('eleccionId', eleccionId);
      setResultado((await pedir<{ verificacion: Verificacion }>(`/votos/verificar?${q}`)).verificacion);
    } catch (e) {
      if (e instanceof ErrorRespuesta) setError(e);
    } finally {
      setConsultando(false);
    }
  }

  // Si llega desde un enlace con el comprobante, se verifica de inmediato.
  useEffect(() => {
    if (params.get('auto') === '1' && inicial) verificar(inicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function enviar(ev: FormEvent) {
    ev.preventDefault();
    verificar();
  }

  return (
    <div className="pagina pagina-angosta">
      <h1>Verificar un voto</h1>
      <p className="entrada">
        Puede usar la <strong>marca de uso única</strong> de su talón o el <strong>ID de la transacción</strong>. La
        consulta la responde el peer de los Observadores, que guarda su propia copia del ledger: no depende de lo que
        diga el Comité.
      </p>
      <form className="formulario" onSubmit={enviar}>
        <div className="campo">
          <label htmlFor="verificar-comprobante">Marca de uso única o ID de transacción</label>
          <input
            id="verificar-comprobante"
            value={comprobante}
            onChange={(e) => setComprobante(e.target.value)}
            placeholder="64 caracteres hexadecimales"
            required
            className="entrada-mono"
          />
        </div>
        <div className="campo">
          <label htmlFor="verificar-eleccion">Elección (solo es necesaria si usa la marca)</label>
          <select id="verificar-eleccion" value={eleccionId} onChange={(e) => setEleccionId(e.target.value)}>
            <option value="">No sé / estoy usando el ID de transacción</option>
            {lista.datos?.elecciones.map((e) => (
              <option key={e.id} value={e.id}>
                {e.titulo} ({e.id})
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="boton-principal" disabled={consultando}>
          {consultando ? 'Consultando…' : 'Verificar en el ledger'}
        </button>
      </form>

      <AvisoError error={error} titulo="No se pudo verificar" />
      {resultado && <Veredicto v={resultado} />}
    </div>
  );
}
