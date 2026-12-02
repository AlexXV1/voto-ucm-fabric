/** Elecciones: registro de elecciones del ledger, papeleta para votar y escrutinio en vivo. */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ErrorRespuesta, pedir } from '../api/cliente';
import type { Comprobante, Eleccion, Operacion, Resultados } from '../api/tipos';
import { usePeticion } from '../api/usePeticion';
import { Recorrido } from '../componentes/Recorrido';
import { AvisoError, Escrutinio, Estado, Hash } from '../componentes/piezas';
import { NOMBRE_ESTADO_ELECCION, formatoFecha, tiempoRestante, tonoEleccion } from '../formato';

function useAhora(cadaMs = 1000) {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAhora(Date.now()), cadaMs);
    return () => window.clearInterval(t);
  }, [cadaMs]);
  return ahora;
}

function LineaTiempo({ eleccion, ahora }: { eleccion: Eleccion; ahora: number }) {
  if (eleccion.estado === 'PROGRAMADA') return <>Abre en {tiempoRestante(eleccion.fechaInicio, ahora)}</>;
  if (eleccion.estado === 'ABIERTA') return <>Cierra en {tiempoRestante(eleccion.fechaTermino, ahora)}</>;
  return <>Cerró el {formatoFecha(eleccion.fechaTermino)}</>;
}

interface ResultadoVoto {
  operacion: Operacion;
  comprobante?: Comprobante;
  error?: ErrorRespuesta;
}

function Papeleta({ eleccion, alVotar }: { eleccion: Eleccion; alVotar: () => void }) {
  const [rut, setRut] = useState('');
  const [clave, setClave] = useState('');
  const [opcion, setOpcion] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [forzar, setForzar] = useState(false);
  const [resultado, setResultado] = useState<ResultadoVoto | null>(null);
  const [errorSinOperacion, setErrorSinOperacion] = useState<ErrorRespuesta | null>(null);

  const habilitada = eleccion.estado === 'ABIERTA' || forzar;
  const descripciones = new Map(eleccion.metadatos?.candidatos.map((c) => [c.id, c.descripcion]) ?? []);

  async function emitir(ev: FormEvent) {
    ev.preventDefault();
    setEnviando(true);
    setResultado(null);
    setErrorSinOperacion(null);
    try {
      const r = await pedir<{ operacion: Operacion; comprobante: Comprobante }>('/votos', {
        metodo: 'POST',
        cuerpo: { eleccionId: eleccion.id, rut, clave, candidatoId: opcion },
      });
      setResultado(r);
      setClave('');
      alVotar();
    } catch (e) {
      if (e instanceof ErrorRespuesta && e.operacion) setResultado({ operacion: e.operacion, error: e });
      else if (e instanceof ErrorRespuesta) setErrorSinOperacion(e);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="papeleta-zona" aria-labelledby="titulo-papeleta">
      <h2 id="titulo-papeleta">Papeleta</h2>
      {eleccion.totalHabilitados === 0 && (
        <div className="aviso">
          <p>
            Esta elección no tiene padrón registrado en el ledger: el chaincode rechazará cualquier voto con{' '}
            <code>NO_HABILITADO</code>. El comité debe registrar el padrón antes de que abra la votación.
          </p>
        </div>
      )}
      {!habilitada && (
        <div className="aviso">
          <p>
            {eleccion.estado === 'PROGRAMADA'
              ? `La votación abre el ${formatoFecha(eleccion.fechaInicio)}.`
              : 'La votación ya cerró.'}{' '}
            El chaincode rechaza votos fuera del horario fijado al crear la elección.
          </p>
          <button type="button" className="boton-texto" onClick={() => setForzar(true)}>
            Intentar votar de todos modos (para demostrar el rechazo)
          </button>
        </div>
      )}
      <form className="papeleta" onSubmit={emitir} aria-disabled={!habilitada}>
        <fieldset disabled={!habilitada || enviando}>
          <legend>Marque una preferencia</legend>
          <ul className="opciones">
            {eleccion.candidatos.map((c) => (
              <li key={c.id}>
                <label className="opcion">
                  <input type="radio" name="opcion" value={c.id} checked={opcion === c.id} onChange={() => setOpcion(c.id)} required />
                  <span className="opcion-id">{c.id}</span>
                  <span className="opcion-texto">
                    {c.nombre}
                    {descripciones.get(c.id) && <small>{descripciones.get(c.id)}</small>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="campos-votante">
            <label>
              RUT
              <input value={rut} onChange={(e) => setRut(e.target.value)} placeholder="20.111.222-2" autoComplete="off" required />
            </label>
            <label>
              Clave de su cuenta
              <input type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="off" required />
            </label>
          </div>
          <button type="submit" className="boton-principal">
            {enviando ? 'Enviando a la red…' : 'Emitir voto'}
          </button>
          <p className="nota">
            ¿Aún no tiene cuenta? <Link to="/cuenta">Créela con su correo institucional</Link>. Su RUT solo se usa para
            autenticarle: en la cadena se registra una credencial anónima derivada de él, nunca su identidad.
          </p>
        </fieldset>
      </form>

      <AvisoError error={errorSinOperacion} titulo="No se pudo emitir el voto" />

      {resultado && (
        <div className="resultado-voto" aria-live="polite">
          {resultado.error ? (
            <div className="aviso aviso-error" role="alert">
              <strong>Voto rechazado</strong>
              <p>
                <code>{resultado.error.error.codigo}</code> {resultado.error.error.mensaje}
              </p>
              <EnlaceVotoAnterior mensaje={resultado.error.error.mensaje} />
            </div>
          ) : (
            resultado.comprobante && <Talon comprobante={resultado.comprobante} />
          )}
          <h3>Recorrido de la transacción</h3>
          <Recorrido operacion={resultado.operacion} />
        </div>
      )}
    </section>
  );
}

/** Ante un doble voto, el chaincode informa la transacción del primer voto: se ofrece verificarla. */
function EnlaceVotoAnterior({ mensaje }: { mensaje: string }) {
  const txId = /transacción ([0-9a-f]{64})/.exec(mensaje)?.[1];
  if (!txId) return null;
  return (
    <p>
      <Link to={`/verificar?comprobante=${txId}&auto=1`}>Ver ese voto anterior en el ledger</Link>
    </p>
  );
}

/** Talón (comprobante) del voto: lo que el votante conserva para verificar. */
function Talon({ comprobante }: { comprobante: Comprobante }) {
  const enlace = `/verificar?eleccion=${encodeURIComponent(comprobante.eleccionId)}&comprobante=${comprobante.marca}&auto=1`;
  return (
    <div className="talon">
      <div className="talon-cuerpo">
        <h3>Voto registrado en el bloque {comprobante.bloque}</h3>
        <dl>
          <dt>Marca de uso única</dt>
          <dd>
            <Hash valor={comprobante.marca} largo={20} />
          </dd>
          <dt>Transacción</dt>
          <dd>
            <Hash valor={comprobante.txId} largo={20} />
          </dd>
        </dl>
        <p className="nota">
          Guarde la marca: con ella puede comprobar en cualquier momento que su voto está en el ledger.{' '}
          <Link to={enlace}>Verificar ahora</Link>
        </p>
      </div>
    </div>
  );
}

export function PaginaElecciones() {
  const { id } = useParams();
  const navegar = useNavigate();
  const ahora = useAhora();
  const lista = usePeticion<{ elecciones: Eleccion[] }>('/elecciones', 5000);
  const elecciones = lista.datos?.elecciones ?? [];
  // Por defecto: una elección abierta CON padrón; luego una programada con padrón; luego cualquier abierta.
  const seleccionada =
    elecciones.find((e) => e.id === id) ??
    elecciones.find((e) => e.estado === 'ABIERTA' && e.totalHabilitados > 0) ??
    elecciones.find((e) => e.estado === 'PROGRAMADA' && e.totalHabilitados > 0) ??
    elecciones.find((e) => e.estado === 'ABIERTA') ??
    elecciones[0] ??
    null;
  const resultados = usePeticion<{ resultados: Resultados }>(
    seleccionada ? `/elecciones/${encodeURIComponent(seleccionada.id)}/resultados` : null,
    4000,
  );

  return (
    <div className="pagina pagina-elecciones">
      <aside className="registro-elecciones" aria-labelledby="titulo-registro">
        <h2 id="titulo-registro">Elecciones en el ledger</h2>
        {lista.cargando && <p className="nota">Consultando el canal…</p>}
        <AvisoError error={lista.error} />
        {!lista.cargando && !lista.error && elecciones.length === 0 && (
          <p className="nota">
            Todavía no hay elecciones. El comité puede crear una en <Link to="/comite">Comité</Link>.
          </p>
        )}
        <ul>
          {elecciones.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className={seleccionada?.id === e.id ? 'fila-eleccion activa' : 'fila-eleccion'}
                aria-current={seleccionada?.id === e.id}
                onClick={() => navegar(`/eleccion/${encodeURIComponent(e.id)}`)}
              >
                <span className="fila-titulo">{e.titulo}</span>
                <span className="fila-meta">
                  <code>{e.id}</code>
                  <Estado tono={tonoEleccion(e.estado)}>{NOMBRE_ESTADO_ELECCION[e.estado]}</Estado>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {seleccionada && (
        <article className="eleccion" key={seleccionada.id}>
          <header className="eleccion-cabecera">
            <p className="eleccion-estado">
              <Estado tono={tonoEleccion(seleccionada.estado)}>{NOMBRE_ESTADO_ELECCION[seleccionada.estado]}</Estado>
              <span>
                <LineaTiempo eleccion={seleccionada} ahora={ahora} />
              </span>
            </p>
            <h1>{seleccionada.titulo}</h1>
            {seleccionada.descripcion && <p className="eleccion-descripcion">{seleccionada.descripcion}</p>}
          </header>

          <div className="eleccion-cuerpo">
            <Papeleta eleccion={seleccionada} alVotar={resultados.recargar} />

            <section className="acta" aria-labelledby="titulo-acta">
              <h2 id="titulo-acta">Escrutinio</h2>
              {resultados.datos ? (
                <Escrutinio resultados={resultados.datos.resultados} />
              ) : (
                <AvisoError error={resultados.error} />
              )}
              <h3>Reglas fijadas en el ledger</h3>
              <dl className="ficha">
                <dt>Votación</dt>
                <dd>
                  {formatoFecha(seleccionada.fechaInicio)} a {formatoFecha(seleccionada.fechaTermino)}
                </dd>
                <dt>Padrón anónimo</dt>
                <dd>{seleccionada.totalHabilitados} credenciales habilitadas</dd>
                <dt>Creada por</dt>
                <dd>
                  {seleccionada.creadaPor.cn} ({seleccionada.creadaPor.mspId})
                  {seleccionada.bloqueCreacion != null && <>, bloque {seleccionada.bloqueCreacion}</>}
                </dd>
                <dt>Hash de metadatos</dt>
                <dd>
                  <Hash valor={seleccionada.metadatosHash} />
                  <span className={`integridad integridad-${seleccionada.integridadMetadatos.toLowerCase()}`}>
                    {seleccionada.integridadMetadatos === 'VERIFICADA' && 'Coincide con los metadatos de PostgreSQL'}
                    {seleccionada.integridadMetadatos === 'ALTERADA' && 'No coincide: los metadatos off-chain fueron alterados'}
                    {seleccionada.integridadMetadatos === 'SIN_METADATOS' && 'Sin metadatos off-chain (creada fuera de la aplicación)'}
                  </span>
                </dd>
              </dl>
            </section>
          </div>
        </article>
      )}
    </div>
  );
}
