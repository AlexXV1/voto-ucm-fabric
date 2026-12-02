/** Rutas de la API REST (prefijo /api). */
import { Router } from 'express';
import * as c from '../controladores/controladores.js';
import { requiereOperador } from '../middleware/autenticacion.js';
import { limitador } from '../middleware/limitador.js';
import { validar } from '../middleware/validar.js';
import * as e from './esquemas.js';

const r = Router();
const limiteSensibles = limitador({ maximo: 30, ventanaMs: 60_000 });

r.get('/salud', c.salud);

// Operadores (comité / observador)
r.post('/auth/ingresar', limiteSensibles, validar({ body: e.ingresar }), c.ingresar);
r.get('/auth/yo', requiereOperador, c.yo);

// Elecciones: lecturas públicas (evaluate), escrituras de operadores (submit)
r.get('/elecciones', c.listarElecciones);
r.get('/elecciones/:id', validar({ params: e.idEleccion }), c.obtenerEleccion);
r.get('/elecciones/:id/resultados', validar({ params: e.idEleccion }), c.resultados);
r.post('/elecciones', requiereOperador, validar({ body: e.crearEleccion }), c.crearEleccion);
r.post('/elecciones/:id/padron', requiereOperador, validar({ params: e.idEleccion }), c.registrarPadron);
r.get('/padron/resumen', requiereOperador, c.resumenPadron);

// Cuentas de estudiantes (off-chain): creación y activación con código enviado al correo institucional
const limiteCuentas = limitador({ maximo: 10, ventanaMs: 60_000 });
r.get('/cuentas/configuracion', c.configuracionCuentas);
r.post('/cuentas/solicitar-codigo', limiteCuentas, validar({ body: e.solicitarCodigo }), c.solicitarCodigo);
r.post('/cuentas/verificar', limiteCuentas, validar({ body: e.verificarCodigo }), c.verificarCodigo);

// Votos
r.post('/votos', limiteSensibles, validar({ body: e.emitirVoto }), c.emitirVoto);
r.get('/votos/verificar', validar({ query: e.verificarVoto }), c.verificarVoto);

// Registro off-chain de operaciones (PostgreSQL)
r.get('/operaciones', validar({ query: e.listarOperaciones }), c.listarOperaciones);
r.get('/operaciones/resumen', c.resumenOperaciones);
r.get('/operaciones/:id', validar({ params: e.idOperacion }), c.obtenerOperacion);

// Red Fabric
r.get('/red/estado', c.estadoRed);
r.get('/red/bloques', c.ultimosBloques);
r.get('/red/bloques/:numero', validar({ params: e.numeroBloque }), c.bloque);

export default r;
