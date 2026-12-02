/** Sesión del operador (comité u observador). El token vive solo en esta pestaña (sessionStorage). */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { pedir } from './api/cliente';
import type { Usuario } from './api/tipos';

interface Sesion {
  token: string;
  usuario: Usuario;
}

interface ValorSesion {
  sesion: Sesion | null;
  ingresar: (usuario: string, clave: string) => Promise<void>;
  salir: () => void;
}

const CLAVE = 'voto-ucm-sesion';
const Contexto = createContext<ValorSesion | null>(null);

function leer(): Sesion | null {
  try {
    const t = sessionStorage.getItem(CLAVE);
    return t ? (JSON.parse(t) as Sesion) : null;
  } catch {
    return null;
  }
}

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(leer);

  const ingresar = useCallback(async (usuario: string, clave: string) => {
    const r = await pedir<Sesion>('/auth/ingresar', { metodo: 'POST', cuerpo: { usuario, clave } });
    setSesion(r);
    try {
      sessionStorage.setItem(CLAVE, JSON.stringify(r));
    } catch {
      /* sin almacenamiento: la sesión dura mientras la página esté abierta */
    }
  }, []);

  const salir = useCallback(() => {
    setSesion(null);
    try {
      sessionStorage.removeItem(CLAVE);
    } catch {
      /* nada que limpiar */
    }
  }, []);

  const valor = useMemo(() => ({ sesion, ingresar, salir }), [sesion, ingresar, salir]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSesion() {
  const c = useContext(Contexto);
  if (!c) throw new Error('useSesion debe usarse dentro de ProveedorSesion');
  return c;
}
