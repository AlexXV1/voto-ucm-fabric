import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorRespuesta, pedir } from './cliente';

/**
 * Consulta GET con recarga periódica opcional. Mantiene los últimos datos
 * mientras recarga (sin parpadeos) e ignora respuestas que llegan tarde.
 */
export function usePeticion<T>(ruta: string | null, intervaloMs?: number) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<ErrorRespuesta | null>(null);
  const [cargando, setCargando] = useState(Boolean(ruta));
  const vigente = useRef(0);

  const recargar = useCallback(async () => {
    if (!ruta) return;
    const id = ++vigente.current;
    try {
      const r = await pedir<T>(ruta);
      if (id === vigente.current) {
        setDatos(r);
        setError(null);
      }
    } catch (e) {
      if (id === vigente.current && e instanceof ErrorRespuesta) setError(e);
    } finally {
      if (id === vigente.current) setCargando(false);
    }
  }, [ruta]);

  useEffect(() => {
    setCargando(Boolean(ruta));
    setDatos(null);
    recargar();
    if (!intervaloMs || !ruta) return undefined;
    const t = window.setInterval(recargar, intervaloMs);
    return () => window.clearInterval(t);
  }, [ruta, intervaloMs, recargar]);

  return { datos, error, cargando, recargar };
}
