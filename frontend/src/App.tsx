import { NavLink, Navigate, Route, Routes } from 'react-router';
import { PaginaComite } from './paginas/Comite';
import { PaginaCuenta } from './paginas/Cuenta';
import { PaginaElecciones } from './paginas/Elecciones';
import { PaginaRed } from './paginas/Red';
import { PaginaTransacciones } from './paginas/Transacciones';
import { PaginaVerificar } from './paginas/Verificar';
import { useSesion } from './sesion';

const SECCIONES = [
  { a: '/', texto: 'Elecciones', fin: false },
  { a: '/verificar', texto: 'Verificar voto', fin: true },
  { a: '/cuenta', texto: 'Crear cuenta', fin: true },
  { a: '/comite', texto: 'Comité', fin: true },
  { a: '/transacciones', texto: 'Transacciones', fin: true },
  { a: '/red', texto: 'Red', fin: true },
];

function Urna() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
      <rect x="4" y="12" width="24" height="16" rx="2" fill="currentColor" />
      <rect x="11" y="3" width="10" height="13" rx="1" fill="var(--hoja)" stroke="var(--timbre)" strokeWidth="2" />
      <rect x="9" y="14" width="14" height="2.5" rx="1" fill="var(--papel)" />
    </svg>
  );
}

export function App() {
  const { sesion } = useSesion();
  return (
    <>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <header className="barra">
        <NavLink to="/" className="marca">
          <Urna />
          <span>
            Voto UCM
            <small>Registro en Hyperledger Fabric</small>
          </span>
        </NavLink>
        <nav aria-label="Secciones">
          <ul>
            {SECCIONES.map((s) => (
              <li key={s.a}>
                <NavLink
                  to={s.a}
                  end={s.fin}
                  className={({ isActive }) => (isActive || (s.a === '/' && location.pathname.startsWith('/eleccion')) ? 'activo' : undefined)}
                >
                  {s.texto}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {sesion && (
          <p className="sesion-actual">
            Operador <strong>{sesion.usuario.usuario}</strong>
            <small>{sesion.usuario.mspId}</small>
          </p>
        )}
      </header>
      <main id="contenido">
        <Routes>
          <Route path="/" element={<PaginaElecciones />} />
          <Route path="/eleccion/:id" element={<PaginaElecciones />} />
          <Route path="/verificar" element={<PaginaVerificar />} />
          <Route path="/cuenta" element={<PaginaCuenta />} />
          <Route path="/comite" element={<PaginaComite />} />
          <Route path="/transacciones" element={<PaginaTransacciones />} />
          <Route path="/red" element={<PaginaRed />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
