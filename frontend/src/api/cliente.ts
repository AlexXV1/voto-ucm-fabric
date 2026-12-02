/** Cliente HTTP de la API. El navegador solo conoce /api: nunca certificados ni llaves. */
import type { ErrorApi, Operacion } from './tipos';

export class ErrorRespuesta extends Error {
  readonly estadoHttp: number;
  readonly error: ErrorApi;
  readonly operacion?: Operacion;

  constructor(estadoHttp: number, error: ErrorApi, operacion?: Operacion) {
    super(error.mensaje);
    this.name = 'ErrorRespuesta';
    this.estadoHttp = estadoHttp;
    this.error = error;
    this.operacion = operacion;
  }
}

interface Opciones {
  metodo?: 'GET' | 'POST';
  cuerpo?: unknown;
  token?: string | null;
  senal?: AbortSignal;
}

export async function pedir<T>(ruta: string, { metodo = 'GET', cuerpo, token, senal }: Opciones = {}): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api${ruta}`, {
      method: metodo,
      signal: senal,
      headers: {
        ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ErrorRespuesta(0, {
      codigo: 'API_NO_DISPONIBLE',
      mensaje: 'No hay respuesta del backend. Inícielo con "npm start" en la carpeta backend.',
    });
  }
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
    throw new ErrorRespuesta(
      respuesta.status,
      datos?.error ?? { codigo: `HTTP_${respuesta.status}`, mensaje: `El backend respondió ${respuesta.status}.` },
      datos?.operacion,
    );
  }
  return datos as T;
}
