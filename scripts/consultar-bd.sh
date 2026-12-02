#!/usr/bin/env bash
# =============================================================================
# consultar-bd.sh — Muestra la base de datos externa (PostgreSQL) para la demo:
# "mostrar la base de datos antes y después del envío" (pauta, criterio 2).
#
#   ./scripts/consultar-bd.sh            resumen + últimas 10 operaciones
#   ./scripts/consultar-bd.sh eventos    línea de tiempo de la última operación
#   ./scripts/consultar-bd.sh guardar    además guarda la salida en evidencias/bd/
# =============================================================================
set -euo pipefail
export MSYS_NO_PATHCONV=1
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
eval "$(grep -E '^PG(USER|DATABASE)=' "$RAIZ/backend/.env")"
psql() { docker exec -i votacion-postgres psql -U "$PGUSER" -d "$PGDATABASE" -P pager=off "$@"; }

consultas() {
  echo "== $(date '+%Y-%m-%d %H:%M:%S') · PostgreSQL ($PGDATABASE) =="
  psql -c "SELECT estado, count(*) AS cantidad FROM operaciones GROUP BY estado ORDER BY estado;"
  psql -c "SELECT to_char(creado_en,'HH24:MI:SS') AS hora, tipo, funcion_chaincode AS funcion, identidad_fabric AS firmante,
                  estado, codigo_error, bloque, codigo_validacion AS validacion, array_to_string(endosantes, '+') AS endosantes,
                  left(tx_id, 12) AS tx
             FROM operaciones ORDER BY creado_en DESC LIMIT 10;"
  if [ "${1:-}" = "eventos" ]; then
    psql -c "SELECT e.etapa, to_char(e.ocurrido_en,'HH24:MI:SS.MS') AS hora, left(e.detalle, 120) AS detalle
               FROM operacion_eventos e
              WHERE e.operacion_id = (SELECT id FROM operaciones ORDER BY creado_en DESC LIMIT 1)
              ORDER BY e.id;"
  fi
}

if [ "${1:-}" = "guardar" ]; then
  mkdir -p "$RAIZ/evidencias/bd"
  archivo="$RAIZ/evidencias/bd/$(date +%Y%m%d-%H%M%S)-operaciones.txt"
  consultas eventos | tee "$archivo"
  echo "→ Evidencia: ${archivo#$RAIZ/}"
else
  consultas "${1:-}"
fi
