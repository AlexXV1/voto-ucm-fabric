/**
 * Crear (o recuperar) la cuenta de votación: RUT + correo institucional + clave,
 * y luego el código de 6 dígitos que llega a ese correo. La cuenta sirve para todas
 * las elecciones; si el estudiante puede votar en cada una lo decide el padrón.
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorRespuesta, pedir } from '../api/cliente';
import { usePeticion } from '../api/usePeticion';
import { AvisoError } from '../componentes/piezas';

interface Configuracion {
  dominioCorreo: string;
  vigenciaMinutos: number;
  largoMinimoClave: number;
}

interface Activacion {
  mensaje: string;
  nombre: string;
  cuentaNueva: boolean;
  habilitado: boolean;
}

export function PaginaCuenta() {
  const cfg = usePeticion<Configuracion>('/cuentas/configuracion').datos;
  const dominio = cfg?.dominioCorreo ?? 'alumnos.ucm.cl';
  const minimo = cfg?.largoMinimoClave ?? 8;

  const [paso, setPaso] = useState<'datos' | 'codigo' | 'listo'>('datos');
  const [rut, setRut] = useState('');
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [repetida, setRepetida] = useState('');
  const [codigo, setCodigo] = useState('');
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState<ErrorRespuesta | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [activacion, setActivacion] = useState<Activacion | null>(null);

  const errorLocal = (mensaje: string) => new ErrorRespuesta(400, { codigo: 'DATOS_INVALIDOS', mensaje });

  async function solicitar(ev?: FormEvent) {
    ev?.preventDefault();
    setError(null);
    if (clave.length < minimo) return setError(errorLocal(`La clave debe tener al menos ${minimo} caracteres.`));
    if (clave !== repetida) return setError(errorLocal('Las claves no coinciden.'));
    setEnviando(true);
    try {
      const r = await pedir<{ mensaje: string }>('/cuentas/solicitar-codigo', { metodo: 'POST', cuerpo: { rut, correo, clave } });
      setAviso(r.mensaje);
      setCodigo('');
      setPaso('codigo');
    } catch (e) {
      if (e instanceof ErrorRespuesta) setError(e);
    } finally {
      setEnviando(false);
    }
    return undefined;
  }

  async function verificar(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      setActivacion(await pedir<Activacion>('/cuentas/verificar', { metodo: 'POST', cuerpo: { rut, correo, codigo } }));
      setClave('');
      setRepetida('');
      setPaso('listo');
    } catch (e) {
      if (e instanceof ErrorRespuesta) setError(e);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="pagina pagina-angosta">
      <h1>Crear cuenta de votación</h1>
      <p className="entrada">
        Use su RUT y su correo institucional. Le enviaremos un código para comprobar que el correo es suyo. La misma
        cuenta le sirve para todas las elecciones de la universidad.
      </p>

      <ol className="pasos-cuenta" aria-label="Pasos">
        <li aria-current={paso === 'datos' ? 'step' : undefined}>Sus datos</li>
        <li aria-current={paso === 'codigo' ? 'step' : undefined}>Código del correo</li>
        <li aria-current={paso === 'listo' ? 'step' : undefined}>Cuenta activa</li>
      </ol>

      {paso === 'datos' && (
        <form className="formulario" onSubmit={solicitar}>
          <div className="campo">
            <label htmlFor="cuenta-rut">RUT</label>
            <input id="cuenta-rut" value={rut} onChange={(e) => setRut(e.target.value)} placeholder="21.111.222-0" autoComplete="off" required />
          </div>
          <div className="campo">
            <label htmlFor="cuenta-correo">Correo institucional</label>
            <input
              id="cuenta-correo"
              type="email"
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
              placeholder={`nombre.apellido@${dominio}`}
              autoComplete="email"
              required
            />
            <small className="nota">Debe ser el correo @{dominio} que la universidad tiene registrado para su RUT.</small>
          </div>
          <div className="fila-campos">
            <div className="campo">
              <label htmlFor="cuenta-clave">Clave nueva</label>
              <input id="cuenta-clave" type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" required minLength={minimo} />
            </div>
            <div className="campo">
              <label htmlFor="cuenta-repetida">Repita la clave</label>
              <input id="cuenta-repetida" type="password" value={repetida} onChange={(e) => setRepetida(e.target.value)} autoComplete="new-password" required />
            </div>
          </div>
          <small className="nota">Al menos {minimo} caracteres. Si ya tenía cuenta, este proceso reemplaza su clave.</small>
          <button type="submit" className="boton-principal" disabled={enviando}>
            {enviando ? 'Enviando…' : 'Enviar código a mi correo'}
          </button>
        </form>
      )}

      {paso === 'codigo' && (
        <form className="formulario" onSubmit={verificar}>
          <div className="aviso">
            <p>{aviso}</p>
          </div>
          <div className="campo">
            <label htmlFor="cuenta-codigo">Código de 6 dígitos</label>
            <input
              id="cuenta-codigo"
              className="entrada-codigo"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="\d{6}"
            />
          </div>
          <button type="submit" className="boton-principal" disabled={enviando || codigo.length !== 6}>
            {enviando ? 'Verificando…' : 'Activar cuenta'}
          </button>
          <p className="nota">
            ¿No llegó? Revise que el RUT y el correo sean los del registro académico.{' '}
            <button type="button" className="boton-texto" onClick={() => setPaso('datos')}>
              Corregir datos
            </button>{' '}
            o{' '}
            <button type="button" className="boton-texto" onClick={() => solicitar()} disabled={enviando}>
              enviar un código nuevo
            </button>
            .
          </p>
          <p className="nota">
            En esta instalación de prueba los correos no salen del computador: se ven en{' '}
            <a href="http://localhost:8025" target="_blank" rel="noreferrer">
              la bandeja local (Mailpit)
            </a>
            .
          </p>
        </form>
      )}

      {paso === 'listo' && activacion && (
        <section className="veredicto veredicto-si" aria-live="polite">
          <h2>
            {activacion.cuentaNueva ? 'Cuenta activada' : 'Clave actualizada'}, {activacion.nombre}
          </h2>
          <p>{activacion.mensaje}</p>
          <p>
            {activacion.habilitado
              ? 'Según el registro académico usted está habilitado: podrá votar en cada elección cuyo padrón lo incluya.'
              : 'El registro académico no lo habilita para votar por ahora; si cree que es un error, contacte a Registro Académico.'}
          </p>
          <Link to="/" className="boton-principal enlace-boton">
            Ir a votar
          </Link>
        </section>
      )}

      <AvisoError error={error} titulo="No se pudo completar" />
    </div>
  );
}
