/** Aplicación Express (sin escuchar puerto: lo hace server.js; así se puede probar con supertest). */
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { logger } from './registro.js';
import { pinoHttp } from 'pino-http';
import { config } from './config/entorno.js';
import { manejoErrores } from './middleware/manejoErrores.js';
import rutas from './rutas/index.js';

export { logger };

export function crearApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(helmet());
  app.use(cors({ origin: config.ORIGEN_FRONTEND }));
  app.use(express.json({ limit: '100kb' }));
  app.use(
    pinoHttp({
      logger,
      redact: ['req.headers.authorization', 'req.headers.cookie'],
      autoLogging: { ignore: (req) => req.url === '/api/salud' },
    }),
  );
  app.use('/api', rutas);
  app.use((req, res) =>
    res.status(404).json({ error: { codigo: 'RUTA_NO_ENCONTRADA', mensaje: `No existe ${req.method} ${req.originalUrl}` } }),
  );
  app.use(manejoErrores);
  return app;
}
