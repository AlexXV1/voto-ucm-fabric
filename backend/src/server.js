/** Punto de entrada: inicia la API y cierra ordenadamente las conexiones (Gateway, PostgreSQL). */
import { crearApp, logger } from './app.js';
import { config } from './config/entorno.js';
import { pool } from './db/pool.js';
import { cerrarConexiones } from './fabric/conexiones.js';

const servidor = crearApp().listen(config.PUERTO, () => {
  logger.info(`API de votación escuchando en http://localhost:${config.PUERTO}/api (canal ${config.FABRIC_CANAL}, chaincode ${config.FABRIC_CHAINCODE})`);
});

function apagar(senal) {
  logger.info(`${senal}: cerrando servidor`);
  servidor.close(async () => {
    cerrarConexiones();
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => apagar('SIGINT'));
process.on('SIGTERM', () => apagar('SIGTERM'));
