/** Logger de la aplicación (pino). Módulo propio para que los servicios lo usen sin importar app.js. */
import pino from 'pino';
import { config } from './config/entorno.js';

export const logger = pino({ level: config.NIVEL_LOG });
