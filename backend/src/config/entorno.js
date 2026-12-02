/**
 * Configuración del backend: lee backend/.env (Node ≥ 21 lo hace sin dependencias)
 * y valida cada variable. Si falta algo, el servidor no arranca y dice qué falta.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const RAIZ_BACKEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ARCHIVO_ENV = path.join(RAIZ_BACKEND, '.env');
if (fs.existsSync(ARCHIVO_ENV) && !process.env.SIN_ARCHIVO_ENV) {
  process.loadEnvFile(ARCHIVO_ENV);
}

const entero = (porDefecto) => z.coerce.number().int().positive().default(porDefecto);

const esquema = z.object({
  PUERTO: entero(4000),
  ORIGEN_FRONTEND: z.string().default('http://localhost:5173'),
  NIVEL_LOG: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  PGHOST: z.string().default('localhost'),
  PGPORT: entero(5434),
  PGDATABASE: z.string().default('votacion'),
  PGUSER: z.string().default('votacion_app'),
  PGPASSWORD: z.string().min(1, 'PGPASSWORD es obligatoria'),

  JWT_SECRETO: z.string().min(32, 'JWT_SECRETO debe tener al menos 32 caracteres'),
  CLAVE_CREDENCIALES: z.string().min(32, 'CLAVE_CREDENCIALES debe tener al menos 32 caracteres'),

  // Cuentas de estudiantes: correo institucional y envío del código de verificación
  CORREO_DOMINIO_ESTUDIANTES: z.string().toLowerCase().default('alumnos.ucm.cl'),
  CORREO_REMITENTE: z.string().default('Voto UCM <no-responder@votacion.local>'),
  CODIGO_VIGENCIA_MIN: entero(15),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PUERTO: entero(1025),
  SMTP_SEGURO: z.enum(['true', 'false']).default('false'),
  SMTP_USUARIO: z.string().optional(),
  SMTP_CLAVE: z.string().optional(),

  FABRIC_CANAL: z.string().default('canal-electoral'),
  FABRIC_CHAINCODE: z.string().default('votacion'),
  FABRIC_ORGANIZACIONES: z.string().default('../network/organizations'),
  FABRIC_IDENTIDAD_LECTURA: z.string().default('observador1'),
  FABRIC_PLAZO_EVALUAR: entero(10000),
  FABRIC_PLAZO_ENDOSAR: entero(20000),
  FABRIC_PLAZO_ENVIAR: entero(10000),
  FABRIC_PLAZO_COMMIT: entero(60000),
});

const resultado = esquema.safeParse(process.env);
if (!resultado.success) {
  const detalle = resultado.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Configuración inválida en backend/.env:\n${detalle}`);
}

export const config = Object.freeze({
  ...resultado.data,
  RAIZ_BACKEND,
  RUTA_ORGANIZACIONES: path.resolve(RAIZ_BACKEND, resultado.data.FABRIC_ORGANIZACIONES),
});
