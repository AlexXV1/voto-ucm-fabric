/** Esquemas de validación de forma de cada endpoint (zod). */
import { z } from 'zod';
import { config } from '../config/entorno.js';

const texto = (max) => z.string().trim().min(1, 'es obligatorio').max(max, `máximo ${max} caracteres`);
const fechaIso = z.iso.datetime({ offset: true, message: 'debe ser una fecha ISO 8601 (p. ej. 2026-12-01T15:00:00.000Z)' });

export const ingresar = z.object({ usuario: texto(40), clave: texto(100) });

// Cuentas de estudiantes: el correo debe ser del dominio institucional configurado.
const correoInstitucional = z
  .string()
  .trim()
  .toLowerCase()
  .max(120)
  .regex(/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/, 'no es un correo válido')
  .refine((c) => c.endsWith(`@${config.CORREO_DOMINIO_ESTUDIANTES}`), {
    message: `debe ser su correo institucional (@${config.CORREO_DOMINIO_ESTUDIANTES})`,
  });

export const solicitarCodigo = z.object({
  rut: texto(15),
  correo: correoInstitucional,
  clave: z.string().min(8, 'debe tener al menos 8 caracteres').max(100, 'máximo 100 caracteres'),
});

export const verificarCodigo = z.object({
  rut: texto(15),
  correo: correoInstitucional,
  codigo: z.string().trim().regex(/^\d{6}$/, 'debe tener 6 dígitos'),
});

export const crearEleccion = z.object({
  id: texto(60).transform((s) => s.toUpperCase()),
  titulo: texto(200),
  descripcion: z.string().trim().max(2000).optional().default(''),
  fechaInicio: fechaIso,
  fechaTermino: fechaIso,
  // El rango 2..10 lo exige el chaincode; aquí solo se acota el tamaño de la solicitud.
  candidatos: z
    .array(
      z.object({
        id: texto(20).transform((s) => s.toUpperCase()),
        nombre: texto(120),
        descripcion: z.string().trim().max(1000).optional().default(''),
      }),
    )
    .min(1, 'debe incluir al menos una opción')
    .max(20),
});

export const idEleccion = z.object({ id: texto(60) });

export const emitirVoto = z.object({
  eleccionId: texto(60),
  rut: texto(15),
  clave: texto(100),
  candidatoId: texto(20).transform((s) => s.toUpperCase()),
});

// "comprobante" acepta la marca de uso única o el ID de la transacción; "marca" se mantiene como alias.
export const verificarVoto = z
  .object({
    eleccionId: z.string().trim().max(60).optional(),
    comprobante: z.string().trim().optional(),
    marca: z.string().trim().optional(),
  })
  .transform(({ eleccionId, comprobante, marca }) => ({ eleccionId: eleccionId || undefined, comprobante: (comprobante || marca || '').toLowerCase() }))
  .refine((q) => /^[0-9a-f]{64}$/.test(q.comprobante), {
    message: 'el comprobante debe ser un hash de 64 caracteres hexadecimales (marca de uso única o ID de transacción)',
    path: ['comprobante'],
  });

export const ESTADOS_OPERACION = [
  'RECIBIDA',
  'PROPUESTA_CREADA',
  'ENDOSADA',
  'ENVIADA_ORDENAMIENTO',
  'CONFIRMADA',
  'RECHAZADA_ENDOSO',
  'INVALIDADA_EN_COMMIT',
  'ERROR_COMUNICACION',
  'RECHAZADA_APLICACION',
];

export const listarOperaciones = z.object({
  estado: z.enum(ESTADOS_OPERACION).optional(),
  tipo: z.enum(['CREAR_ELECCION', 'REGISTRAR_PADRON', 'EMITIR_VOTO']).optional(),
  eleccionId: z.string().trim().max(60).optional(),
  limite: z.coerce.number().int().min(1).max(200).default(50),
  desplazamiento: z.coerce.number().int().min(0).default(0),
});

export const idOperacion = z.object({ id: z.uuid('identificador de operación inválido') });

export const numeroBloque = z.object({ numero: z.coerce.number().int().min(0) });
