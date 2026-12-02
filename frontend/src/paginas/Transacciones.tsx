/** Registro off-chain (PostgreSQL) de todas las transacciones enviadas, con su recorrido. */
import { useMemo, useState } from 'react';
import type { EstadoOperacion, Operacion } from '../api/tipos';
import { usePeticion } from '../api/usePeticion';
import { Recorrido } from '../componentes/Recorrido';
import { AvisoError, Estado, Hash } from '../componentes/piezas';
import { NOMBRE_ESTADO_OPERACION, NOMBRE_TIPO, formatoHora, tonoOperacion } from '../formato';

type Filtro = 'todas' | 'confirmadas' | 'rechazadas';
const RECHAZOS: EstadoOperacion[] = ['RECHAZADA_ENDOSO', 'INVALIDADA_EN_COMMIT', 'RECHAZADA_APLICACION', 'ERROR_COMUNICACION'];

function Detalle({ id }: { id: string }) {
  const { datos, error } = usePeticion<{ operacion: Operacion }>(`/operaciones/${id}`);
  if (error) return <AvisoError error={error} />;
  if (!datos) return <p className="nota">Cargando…</p>;
  const op = datos.operacion;
  return (
    <div className="detalle-operacion">
      <h2>
        {NOMBRE_TIPO[op.tipo]} <code>{op.funcion_chaincode}</code>
      </h2>
      <dl className="ficha">
        <dt>Estado</dt>
        <dd>
          <Estado tono={tonoOperacion(op.estado)}>{NOMBRE_ESTADO_OPERACION[op.estado]}</Estado>
        </dd>
        <dt>Firmó</dt>
        <dd>
          {op.identidad_fabric} ({op.msp_id}){op.usuario ? `, operador ${op.usuario}` : ', sin usuario asociado (secreto del voto)'}
        </dd>
        <dt>Transacción</dt>
        <dd>
          <Hash valor={op.tx_id} largo={24} />
        </dd>
        {op.bloque != null && (
          <>
            <dt>Bloque</dt>
            <dd>
              {op.bloque} ({op.codigo_validacion})
            </dd>
          </>
        )}
        {op.duracion_ms != null && (
          <>
            <dt>Duración</dt>
            <dd>{op.duracion_ms} ms</dd>
          </>
        )}
        {op.codigo_error && (
          <>
            <dt>Rechazo</dt>
            <dd>
              <code>{op.codigo_error}</code> {op.mensaje_error}
            </dd>
          </>
        )}
      </dl>
      <h3>Recorrido</h3>
      <Recorrido operacion={op} />
      <h3>Datos enviados (fila de PostgreSQL)</h3>
      <pre className="json">{JSON.stringify(op.solicitud, null, 2)}</pre>
      {op.resultado != null && (
        <>
          <h3>Respuesta del chaincode</h3>
          <pre className="json">{JSON.stringify(op.resultado, null, 2)}</pre>
        </>
      )}
    </div>
  );
}

export function PaginaTransacciones() {
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const lista = usePeticion<{ total: number; operaciones: Operacion[] }>('/operaciones?limite=200', 3000);
  const resumen = usePeticion<{ resumen: { estado: EstadoOperacion; cantidad: number }[] }>('/operaciones/resumen', 3000);

  const operaciones = useMemo(() => {
    const todas = lista.datos?.operaciones ?? [];
    if (filtro === 'confirmadas') return todas.filter((o) => o.estado === 'CONFIRMADA');
    if (filtro === 'rechazadas') return todas.filter((o) => RECHAZOS.includes(o.estado));
    return todas;
  }, [lista.datos, filtro]);

  const conteo = (estados: EstadoOperacion[]) =>
    (resumen.datos?.resumen ?? []).filter((r) => estados.includes(r.estado)).reduce((s, r) => s + r.cantidad, 0);

  return (
    <div className="pagina pagina-transacciones">
      <header className="cabecera-pagina">
        <h1>Transacciones</h1>
        <p className="entrada">
          Tabla <code>operaciones</code> de PostgreSQL: cada solicitud que la aplicación envió a Fabric, con su estado
          final. Se actualiza cada 3 segundos.
        </p>
        <p className="totales">
          <span>
            <strong>{conteo(['CONFIRMADA'])}</strong> confirmadas en el ledger
          </span>
          <span>
            <strong>{conteo(['RECHAZADA_ENDOSO'])}</strong> rechazadas por el chaincode
          </span>
          <span>
            <strong>{conteo(['RECHAZADA_APLICACION'])}</strong> rechazadas por la aplicación
          </span>
          <span>
            <strong>{conteo(['INVALIDADA_EN_COMMIT', 'ERROR_COMUNICACION'])}</strong> invalidadas o con falla de red
          </span>
        </p>
      </header>

      <div className="filtros" role="radiogroup" aria-label="Filtrar transacciones">
        {(['todas', 'confirmadas', 'rechazadas'] as Filtro[]).map((f) => (
          <button key={f} type="button" role="radio" aria-checked={filtro === f} className={filtro === f ? 'filtro activo' : 'filtro'} onClick={() => setFiltro(f)}>
            {f === 'todas' ? 'Todas' : f === 'confirmadas' ? 'Confirmadas' : 'Rechazadas'}
          </button>
        ))}
      </div>

      <AvisoError error={lista.error} />

      <div className="transacciones-cuerpo">
        <div className="tabla-envoltura">
          <table className="tabla">
            <thead>
              <tr>
                <th scope="col">Hora</th>
                <th scope="col">Operación</th>
                <th scope="col">Firmó</th>
                <th scope="col">Estado</th>
                <th scope="col">Bloque</th>
                <th scope="col">Transacción</th>
              </tr>
            </thead>
            <tbody>
              {operaciones.map((o) => (
                <tr key={o.id} className={seleccion === o.id ? 'activa' : undefined}>
                  <td>{formatoHora(o.creado_en)}</td>
                  <td>
                    <button type="button" className="enlace-fila" onClick={() => setSeleccion(o.id)}>
                      {NOMBRE_TIPO[o.tipo]}
                    </button>
                    <small>
                      {o.funcion_chaincode}
                      {o.eleccion_id ? ` en ${o.eleccion_id}` : ''}
                    </small>
                  </td>
                  <td>
                    {o.identidad_fabric}
                    <small>{o.msp_id}</small>
                  </td>
                  <td>
                    <Estado tono={tonoOperacion(o.estado)}>{NOMBRE_ESTADO_OPERACION[o.estado]}</Estado>
                    {o.codigo_error && <small className="codigo">{o.codigo_error}</small>}
                  </td>
                  <td>{o.bloque ?? '—'}</td>
                  <td>
                    <code className="hash" title={o.tx_id ?? undefined}>
                      {o.tx_id ? `${o.tx_id.slice(0, 10)}…` : '—'}
                    </code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!lista.cargando && operaciones.length === 0 && <p className="nota vacio">No hay transacciones con este filtro.</p>}
        </div>
        <aside className="panel-detalle" aria-label="Detalle de la transacción">
          {seleccion ? <Detalle id={seleccion} key={seleccion} /> : <p className="nota">Seleccione una transacción para ver su recorrido completo.</p>}
        </aside>
      </div>
    </div>
  );
}
