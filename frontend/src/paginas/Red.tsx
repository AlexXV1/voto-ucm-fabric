/** Estado de la red Fabric y explorador de bloques (qscc), con verificación del encadenamiento. */
import { useState } from 'react';
import type { Bloque, EstadoRed, ResumenBloque } from '../api/tipos';
import { usePeticion } from '../api/usePeticion';
import { AvisoError, Estado, Hash } from '../componentes/piezas';
import { NOMBRE_ORG, formatoFecha } from '../formato';

function DetalleBloque({ numero }: { numero: number }) {
  const { datos, error } = usePeticion<{ bloque: Bloque }>(`/red/bloques/${numero}`);
  if (error) return <AvisoError error={error} />;
  if (!datos) return <p className="nota">Leyendo el bloque {numero}…</p>;
  const b = datos.bloque;
  return (
    <div className="detalle-bloque">
      <h2>Bloque {b.numero}</h2>
      <dl className="ficha">
        <dt>Hash del bloque anterior</dt>
        <dd>
          <Hash valor={b.hashAnterior || null} largo={24} />
          {b.enlace && (
            <span className={b.enlace.verificado ? 'integridad integridad-verificada' : 'integridad integridad-alterada'}>
              {b.enlace.verificado
                ? `Coincide con el hash calculado del encabezado del bloque ${b.numero - 1}`
                : 'No coincide con el bloque anterior'}
            </span>
          )}
          {!b.enlace && <span className="nota">Bloque génesis: no tiene anterior</span>}
        </dd>
        <dt>Hash de los datos</dt>
        <dd>
          <Hash valor={b.hashDatos} largo={24} />
          <span className={b.datosIntegros ? 'integridad integridad-verificada' : 'integridad integridad-alterada'}>
            {b.datosIntegros ? 'Recalculado desde las transacciones: coincide' : 'No coincide con las transacciones'}
          </span>
        </dd>
        <dt>Hash de este encabezado</dt>
        <dd>
          <Hash valor={b.hashCabecera} largo={24} />
          <span className="nota">El bloque {b.numero + 1} debe apuntar a este valor</span>
        </dd>
      </dl>
      <h3>Transacciones ({b.cantidadTransacciones})</h3>
      <ul className="lista-tx">
        {b.transacciones.map((t) => (
          <li key={t.indice}>
            <p>
              <strong>{t.funcion ?? (t.tipo === 'CONFIG' ? 'Configuración del canal' : t.tipo)}</strong>
              {t.chaincode && <> en <code>{t.chaincode}</code></>}{' '}
              {t.codigoValidacion && (
                <Estado tono={t.codigoValidacion === 'VALID' ? 'sellado' : 'rechazo'}>{t.codigoValidacion}</Estado>
              )}
            </p>
            <p className="nota">
              Creada por {t.creador.cn} ({t.creador.mspId}) el {formatoFecha(t.fecha)}
              {t.endosantes.length > 0 && <>. Endosaron: {t.endosantes.map((e) => `${e.nodo ?? e.cn} (${e.mspId})`).join(', ')}</>}
            </p>
            {t.txId && <Hash valor={t.txId} largo={24} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PaginaRed() {
  const estado = usePeticion<EstadoRed>('/red/estado', 5000);
  const bloques = usePeticion<{ altura: number; bloques: ResumenBloque[] }>('/red/bloques', 5000);
  const [bloque, setBloque] = useState<number | null>(null);
  const red = estado.datos;

  return (
    <div className="pagina pagina-red">
      <header className="cabecera-pagina">
        <h1>Red Fabric</h1>
        {red && (
          <p className="entrada">
            Canal <code>{red.canal}</code> con el chaincode <code>{red.chaincode}</code>. Política de endoso{' '}
            <code>{red.politicaEndoso}</code>. Consenso {red.consenso}.
          </p>
        )}
      </header>
      <AvisoError error={estado.error} />

      {red && (
        <section aria-labelledby="titulo-peers">
          <h2 id="titulo-peers">
            Peers{' '}
            <Estado tono={red.sincronizados ? 'sellado' : 'rechazo'}>
              {red.sincronizados ? `Sincronizados en ${red.altura} bloques` : 'Alturas distintas'}
            </Estado>
          </h2>
          <div className="tabla-envoltura">
            <table className="tabla">
              <thead>
                <tr>
                  <th scope="col">Peer</th>
                  <th scope="col">Organización</th>
                  <th scope="col">Rol</th>
                  <th scope="col">Altura</th>
                  <th scope="col">Hash del último bloque</th>
                </tr>
              </thead>
              <tbody>
                {red.peers.map((p) => (
                  <tr key={p.alias}>
                    <td>
                      {p.host}
                      <small>puerto {p.puerto}</small>
                    </td>
                    <td>
                      {NOMBRE_ORG[p.mspId]}
                      <small>{p.mspId}</small>
                    </td>
                    <td>{p.rol}</td>
                    <td>{p.disponible ? p.altura : <Estado tono="rechazo">Sin respuesta</Estado>}</td>
                    <td>{p.disponible ? <code className="hash">{p.hashBloqueActual?.slice(0, 16)}…</code> : p.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="nota">
            Servicio de ordenamiento: {red.orderers.map((o) => `${o.host}:${o.puerto}`).join(', ')} (OrdererMSP). Cada
            peer guarda su propia copia del ledger: la misma altura y el mismo hash indican que todos tienen la misma cadena.
          </p>
        </section>
      )}

      <div className="red-bloques">
        <section aria-labelledby="titulo-bloques">
          <h2 id="titulo-bloques">Últimos bloques</h2>
          <AvisoError error={bloques.error} />
          <ol className="cadena" reversed>
            {bloques.datos?.bloques.map((b) => (
              <li key={b.numero}>
                <button type="button" className={bloque === b.numero ? 'eslabon activo' : 'eslabon'} onClick={() => setBloque(b.numero)}>
                  <span className="eslabon-numero">{b.numero}</span>
                  <span className="eslabon-cuerpo">
                    {b.transacciones.map((t, i) => (
                      <span key={i} className="eslabon-tx">
                        {t.funcion ?? (t.tipo === 'CONFIG' ? 'Configuración del canal' : t.tipo)}
                        {t.codigoValidacion && t.codigoValidacion !== 'VALID' && <em> {t.codigoValidacion}</em>}
                      </span>
                    ))}
                    <code className="hash">{b.hashCabecera.slice(0, 12)}…</code>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
        <aside className="panel-detalle" aria-label="Detalle del bloque">
          {bloque != null ? <DetalleBloque numero={bloque} key={bloque} /> : <p className="nota">Seleccione un bloque para ver su encabezado y sus transacciones.</p>}
        </aside>
      </div>
    </div>
  );
}
