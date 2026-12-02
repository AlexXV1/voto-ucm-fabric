/**
 * Datos de prueba: operadores de la aplicación y registro académico simulado.
 * Son datos FICTICIOS (RUT con dígito verificador válido; correos con ".demo").
 *
 * - Los estudiantes "con cuenta" quedan con la clave CLAVE_ESTUDIANTES (para las pruebas automáticas).
 * - Los estudiantes "sin cuenta" deben crearla en la aplicación (RUT + correo + clave + código por correo).
 * - Al repetir la semilla NO se sobrescriben las claves que los estudiantes crearon.
 *
 * Uso: npm run db:semilla      (idempotente)
 */
import bcrypt from 'bcryptjs';
import { config } from '../src/config/entorno.js';
import { pool } from '../src/db/pool.js';
import { digitoVerificador } from '../src/utilidades/rut.js';

const claveComite = process.env.CLAVE_OPERADOR_COMITE;
const claveObservador = process.env.CLAVE_OPERADOR_OBSERVADOR;
const claveEstudiantes = process.env.CLAVE_ESTUDIANTES;
for (const [n, v] of Object.entries({ claveComite, claveObservador, claveEstudiantes })) {
  if (!v) throw new Error(`Falta ${n} en backend/.env (CLAVE_OPERADOR_COMITE, CLAVE_OPERADOR_OBSERVADOR, CLAVE_ESTUDIANTES)`);
}

const USUARIOS = [
  { usuario: 'comite', nombre: 'Operador del Comité Electoral', rol_app: 'comite', identidad: 'operador-comite', clave: claveComite },
  { usuario: 'observador', nombre: 'Observadora de la Lista Azul', rol_app: 'observador', identidad: 'observador1', clave: claveObservador },
];

// [cuerpo del RUT, nombre, carrera, habilitado, ¿con cuenta?]
const ESTUDIANTES = [
  [20111222, 'Valentina Rojas Muñoz', 'Ingeniería Civil Informática', true, true],
  [20222333, 'Matías González Soto', 'Ingeniería Civil Informática', true, true],
  [20333444, 'Catalina Fuentes Díaz', 'Medicina', true, true],
  [20444555, 'Benjamín Contreras Vera', 'Derecho', true, true],
  [20555666, 'Javiera Morales Paredes', 'Enfermería', true, true],
  [20666777, 'Tomás Herrera Castillo', 'Agronomía', true, true],
  [20777888, 'Fernanda Silva Navarro', 'Pedagogía en Inglés', true, true],
  [20888999, 'Diego Espinoza Lagos', 'Ingeniería Comercial', true, true],
  [19123456, 'Antonia Reyes Bravo', 'Psicología', true, true],
  [19234567, 'Joaquín Pizarro Olivares', 'Kinesiología', true, true],
  [19345678, 'Isidora Vargas Tapia', 'Arquitectura', true, true],
  [19456789, 'Lucas Sepúlveda Araya', 'Ingeniería Civil Informática', true, true],
  // Matrícula suspendida: puede autenticarse, pero no entra al padrón on-chain
  [18999000, 'Ignacio Carrasco Mella', 'Ingeniería Civil Informática', false, true],
  // Sin cuenta: para demostrar la creación de cuenta con verificación de correo
  [21111222, 'Martina Soto Reyes', 'Ingeniería Civil Informática', true, false],
  [21222333, 'Vicente Lagos Fuentes', 'Medicina', true, false],
  [21333444, 'Josefa Díaz Herrera', 'Derecho', true, false],
];

/** nombre.apellido.demo@dominio, sin tildes. El sufijo .demo evita coincidir con correos reales. */
function correoDe(nombreCompleto) {
  const [nombre, apellido] = nombreCompleto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(' ');
  return `${nombre}.${apellido}.demo@${config.CORREO_DOMINIO_ESTUDIANTES}`;
}

async function main() {
  for (const u of USUARIOS) {
    const hash = await bcrypt.hash(u.clave, 10);
    await pool.query(
      `INSERT INTO usuarios (usuario, nombre, clave_hash, rol_app, identidad_fabric)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (usuario) DO UPDATE SET nombre = EXCLUDED.nombre, clave_hash = EXCLUDED.clave_hash,
         rol_app = EXCLUDED.rol_app, identidad_fabric = EXCLUDED.identidad_fabric`,
      [u.usuario, u.nombre, hash, u.rol_app, u.identidad],
    );
  }
  const hashEst = await bcrypt.hash(claveEstudiantes, 10);
  for (const [cuerpo, nombre, carrera, habilitado, conCuenta] of ESTUDIANTES) {
    const rut = `${cuerpo}-${digitoVerificador(cuerpo)}`;
    // La clave solo se fija al crear el registro: nunca se pisa una clave elegida por el estudiante.
    await pool.query(
      `INSERT INTO estudiantes (rut, nombre, carrera, correo, habilitado, clave_hash, cuenta_activada_en)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::boolean THEN now() END)
       ON CONFLICT (rut) DO UPDATE SET nombre = EXCLUDED.nombre, carrera = EXCLUDED.carrera,
         correo = EXCLUDED.correo, habilitado = EXCLUDED.habilitado`,
      [rut, nombre, carrera, correoDe(nombre), habilitado, conCuenta ? hashEst : null, conCuenta],
    );
  }
  const { rows: us } = await pool.query('SELECT usuario, rol_app, identidad_fabric FROM usuarios ORDER BY id');
  const { rows: es } = await pool.query(
    `SELECT rut, nombre, correo, habilitado, (cuenta_activada_en IS NOT NULL) AS con_cuenta FROM estudiantes ORDER BY id`,
  );
  console.log('Operadores:');
  console.table(us);
  console.log('Registro académico (padrón simulado):');
  console.table(es);
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
