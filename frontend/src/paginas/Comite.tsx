/**
 * Panel del comité: crear elecciones y cargar el padrón anónimo.
 * Cualquier operador autenticado puede ENVIAR la solicitud; si su identidad
 * Fabric no tiene rol "comite", es el chaincode quien la rechaza (y queda registrado).
 */
import { useState, type FormEvent } from 'react';
import { ErrorRespuesta, pedir } from '../api/cliente';
import type { Eleccion, Operacion } from '../api/tipos';
import { usePeticion } from '../api/usePeticion';
import { Recorrido } from '../componentes/Recorrido';
import { AvisoError, Estado } from '../componentes/piezas';
import { NOMBRE_ESTADO_ELECCION, formatoFecha, tonoEleccion } from '../formato';
import { useSesion } from '../sesion';

/** Fecha local para <input type="datetime-local"> a partir de "ahora + minutos". */
function localEnMinutos(min: number) {
  const d = new Date(Date.now() + min * 60000);
  d.setSeconds(0, 0);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

interface Resultado {
  titulo: string;
  operacion: Operacion;
  error?: ErrorRespuesta;
}

function Ingreso() {
  const { ingresar } = useSesion();
  const [usuario, setUsuario] = useState('comite');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<ErrorRespuesta | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      await ingresar(usuario, clave);
    } catch (e) {
      if (e instanceof ErrorRespuesta) setError(e);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="pagina pagina-angosta">
      <h1>Ingreso de operadores</h1>
      <p className="entrada">
        Cada operador firma sus transacciones con una identidad X.509 emitida por la CA de su organización. El
        backend guarda esas credenciales: el navegador nunca las recibe.
      </p>
      <form className="formulario" onSubmit={enviar}>
        <div className="campo">
          <label htmlFor="ingreso-usuario">Usuario</label>
          <select id="ingreso-usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)}>
            <option value="comite">comite (Comité Electoral)</option>
            <option value="observador">observador (Observadores)</option>
          </select>
        </div>
        <div className="campo">
          <label htmlFor="ingreso-clave">Clave</label>
          <input id="ingreso-clave" type="password" value={clave} onChange={(e) => setClave(e.target.value)} required autoComplete="current-password" />
        </div>
        <button type="submit" className="boton-principal" disabled={enviando}>
          {enviando ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
      <AvisoError error={error} titulo="No se pudo ingresar" />
    </div>
  );
}

function FormularioEleccion({ alTerminar }: { alTerminar: (r: Resultado) => void }) {
  const { sesion } = useSesion();
  const [id, setId] = useState(`CEE-${new Date().getFullYear()}`);
  const [titulo, setTitulo] = useState('Elección Centro de Estudiantes');
  const [descripcion, setDescripcion] = useState('Elección de la directiva del centro de estudiantes.');
  const [inicio, setInicio] = useState(localEnMinutos(2));
  const [termino, setTermino] = useState(localEnMinutos(62));
  const [candidatos, setCandidatos] = useState([
    { id: 'L1', nombre: 'Lista Azul', descripcion: 'Transparencia y participación' },
    { id: 'L2', nombre: 'Lista Verde', descripcion: 'Bienestar estudiantil' },
    { id: 'BLANCO', nombre: 'Voto en blanco', descripcion: '' },
  ]);
  const [enviando, setEnviando] = useState(false);
  const [errorForma, setErrorForma] = useState<ErrorRespuesta | null>(null);

  const cambiar = (i: number, campo: 'id' | 'nombre' | 'descripcion', valor: string) =>
    setCandidatos((cs) => cs.map((c, j) => (j === i ? { ...c, [campo]: valor } : c)));

  async function crear(ev: FormEvent) {
    ev.preventDefault();
    setEnviando(true);
    setErrorForma(null);
    try {
      const r = await pedir<{ operacion: Operacion; eleccion: Eleccion }>('/elecciones', {
        metodo: 'POST',
        token: sesion?.token,
        cuerpo: {
          id,
          titulo,
          descripcion,
          fechaInicio: new Date(inicio).toISOString(),
          fechaTermino: new Date(termino).toISOString(),
          candidatos,
        },
      });
      alTerminar({ titulo: `Elección ${r.eleccion.id} creada`, operacion: r.operacion });
    } catch (e) {
      if (e instanceof ErrorRespuesta && e.operacion) alTerminar({ titulo: 'Creación rechazada', operacion: e.operacion, error: e });
      else if (e instanceof ErrorRespuesta) setErrorForma(e);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="formulario formulario-eleccion" onSubmit={crear}>
      <div className="fila-campos">
        <label>
          Identificador
          <input value={id} onChange={(e) => setId(e.target.value.toUpperCase())} required className="entrada-mono" />
        </label>
        <label className="campo-ancho">
          Título
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} required />
        </label>
      </div>
      <label>
        Descripción (se guarda off-chain; en la cadena queda su hash)
        <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={2} />
      </label>
      <div className="fila-campos">
        <label>
          Inicio de la votación
          <input type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} required />
        </label>
        <label>
          Término
          <input type="datetime-local" value={termino} onChange={(e) => setTermino(e.target.value)} required />
        </label>
      </div>
      <fieldset className="candidatos">
        <legend>Opciones de la papeleta (el chaincode exige entre 2 y 10)</legend>
        {candidatos.map((c, i) => (
          <div className="fila-candidato" key={i}>
            <input aria-label={`Identificador de la opción ${i + 1}`} value={c.id} onChange={(e) => cambiar(i, 'id', e.target.value.toUpperCase())} className="entrada-mono" required />
            <input aria-label={`Nombre de la opción ${i + 1}`} value={c.nombre} onChange={(e) => cambiar(i, 'nombre', e.target.value)} required />
            <input aria-label={`Propuesta de la opción ${i + 1}`} value={c.descripcion} onChange={(e) => cambiar(i, 'descripcion', e.target.value)} placeholder="Propuesta (opcional)" />
            <button type="button" className="boton-mini" onClick={() => setCandidatos((cs) => cs.filter((_, j) => j !== i))} aria-label={`Quitar la opción ${c.id}`}>
              Quitar
            </button>
          </div>
        ))}
        <button
          type="button"
          className="boton-texto"
          onClick={() => setCandidatos((cs) => [...cs, { id: `L${cs.length + 1}`, nombre: '', descripcion: '' }])}
        >
          Agregar opción
        </button>
      </fieldset>
      <button type="submit" className="boton-principal" disabled={enviando}>
        {enviando ? 'Enviando a la red…' : 'Crear elección'}
      </button>
      <AvisoError error={errorForma} titulo="La solicitud no es válida" />
    </form>
  );
}

export function PaginaComite() {
  const { sesion, salir } = useSesion();
  const lista = usePeticion<{ elecciones: Eleccion[] }>(sesion ? '/elecciones' : null, 5000);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [cargandoPadron, setCargandoPadron] = useState<string | null>(null);

  if (!sesion) return <Ingreso />;
  const u = sesion.usuario;

  async function registrarPadron(eleccionId: string) {
    setCargandoPadron(eleccionId);
    try {
      const r = await pedir<{ registrados: number; operaciones: Operacion[] }>(`/elecciones/${encodeURIComponent(eleccionId)}/padron`, {
        metodo: 'POST',
        token: sesion?.token,
      });
      setResultado({ titulo: `${r.registrados} credenciales anónimas registradas en ${eleccionId}`, operacion: r.operaciones[r.operaciones.length - 1] });
      lista.recargar();
    } catch (e) {
      if (e instanceof ErrorRespuesta && e.operacion) setResultado({ titulo: 'Registro del padrón rechazado', operacion: e.operacion, error: e });
      else if (e instanceof ErrorRespuesta) setResultado(null);
    } finally {
      setCargandoPadron(null);
    }
  }

  return (
    <div className="pagina pagina-comite">
      <header className="identidad">
        <div>
          <h1>Comité Electoral</h1>
          <p>
            Sesión de <strong>{u.nombre}</strong>. Sus transacciones se firman con la identidad{' '}
            <code>{u.identidad}</code> de <strong>{u.mspId}</strong> ({u.identidadDescripcion}).
          </p>
          {u.rolApp !== 'comite' && (
            <p className="aviso">
              Esta identidad no tiene el rol <code>comite</code>. Puede enviar el formulario: el chaincode rechazará
              la operación y el rechazo quedará registrado.
            </p>
          )}
        </div>
        <button type="button" className="boton-secundario" onClick={salir}>
          Cerrar sesión
        </button>
      </header>

      <div className="comite-cuerpo">
        <section aria-labelledby="titulo-nueva">
          <h2 id="titulo-nueva">Nueva elección</h2>
          <p className="nota">
            Las fechas y opciones quedan fijas en el ledger: nadie puede adelantar, extender ni agregar opciones después.
          </p>
          <FormularioEleccion
            alTerminar={(r) => {
              setResultado(r);
              lista.recargar();
            }}
          />
        </section>

        <section aria-labelledby="titulo-padron">
          <h2 id="titulo-padron">Padrón anónimo</h2>
          <p className="nota">
            Se calcula una credencial HMAC por cada estudiante habilitado en PostgreSQL y se registran solo esas
            credenciales en la cadena. Debe hacerse antes de que abra la votación.
          </p>
          <ul className="lista-padron">
            {lista.datos?.elecciones.map((e) => (
              <li key={e.id}>
                <span>
                  <strong>{e.titulo}</strong> <code>{e.id}</code>
                  <br />
                  <small>
                    Abre {formatoFecha(e.fechaInicio)}, {e.totalHabilitados} credenciales en el ledger
                  </small>
                </span>
                <Estado tono={tonoEleccion(e.estado)}>{NOMBRE_ESTADO_ELECCION[e.estado]}</Estado>
                <button type="button" className="boton-secundario" onClick={() => registrarPadron(e.id)} disabled={cargandoPadron !== null}>
                  {cargandoPadron === e.id ? 'Registrando…' : 'Registrar padrón'}
                </button>
              </li>
            ))}
          </ul>
          <AvisoError error={lista.error} />
        </section>
      </div>

      {resultado && (
        <section className="resultado-operacion" aria-live="polite">
          <h2>{resultado.titulo}</h2>
          {resultado.error && (
            <div className="aviso aviso-error" role="alert">
              <p>
                <code>{resultado.error.error.codigo}</code> {resultado.error.error.mensaje}
              </p>
            </div>
          )}
          <Recorrido operacion={resultado.operacion} />
        </section>
      )}
    </div>
  );
}
