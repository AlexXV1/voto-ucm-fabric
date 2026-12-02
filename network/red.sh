#!/usr/bin/env bash
# =============================================================================
# red.sh — Orquestador de la red Fabric del proyecto (se ejecuta en el host).
# Funciona en Git Bash (Windows) y en WSL/Linux. Solo requiere Docker.
#
#   ./network/red.sh up          CAs → identidades → orderers/peers → canal
#   ./network/red.sh chaincode   ciclo de vida: package → install → approve ×3 → commit
#   ./network/red.sh estado      contenedores, altura del canal, orderers, chaincode
#   ./network/red.sh prueba-raft detiene al líder Raft y verifica que la red sigue operando
#   ./network/red.sh cli         terminal interactiva en el contenedor cli
#   ./network/red.sh down        detiene la red y BORRA certificados, ledger y volúmenes
#
# Cada acción guarda su salida (sin colores) en evidencias/red/<fecha>-<accion>.log
# =============================================================================
set -euo pipefail
export MSYS_NO_PATHCONV=1          # Git Bash: no convertir rutas /work/... a C:/...

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ/network"

[ -f .env ] || { cp .env.example .env; echo "Se creó network/.env a partir de .env.example"; }
set -a; source ./.env; set +a

DC=(docker compose --env-file .env -p "${COMPOSE_PROJECT_NAME}" -f compose/compose-ca.yaml -f compose/compose-red.yaml)
CAS=(ca.comite.example.com ca.universidad.example.com ca.observadores.example.com ca.orderer.example.com)
NODOS=(orderer1.example.com orderer2.example.com orderer3.example.com
       peer0.comite.example.com peer1.comite.example.com
       peer0.universidad.example.com peer0.observadores.example.com cli)
EVID="$RAIZ/evidencias/red"

# Ejecuta un comando guardando su salida en evidencias/red/
con_evidencia() {
  local nombre=$1; shift
  mkdir -p "$EVID"
  local archivo; archivo="$EVID/$(date +%Y%m%d-%H%M%S)-${nombre}.log"
  { echo "# $(date '+%Y-%m-%d %H:%M:%S %z') — red.sh ${nombre}"; echo; } > "$archivo"
  set +e
  "$@" 2>&1 | tee >(sed -r 's/\x1B\[[0-9;]*[mK]//g' >> "$archivo")
  local rc=${PIPESTATUS[0]}
  set -e
  sleep 1
  echo "→ Evidencia: ${archivo#$RAIZ/}"
  return "$rc"
}

esperar_archivo() {
  local f=$1 i=0
  until [ -s "$f" ]; do
    i=$((i + 1)); [ $i -gt 60 ] && { echo "No apareció $f"; return 1; }
    sleep 1
  done
}

levantar() {
  echo ">>> Verificando Docker"
  docker info --format 'Docker {{.ServerVersion}} · {{.NCPU}} CPU · {{.MemTotal}} bytes' || {
    echo "Docker no está disponible. Inicie Docker Desktop."; exit 1; }

  if [ -d organizations/peerOrganizations ]; then
    echo "Ya existe material criptográfico. Ejecute './network/red.sh down' para partir de cero."; exit 1
  fi

  echo ">>> 1/4 Autoridades certificadoras"
  mkdir -p organizations/fabric-ca/{comite,universidad,observadores,orderer} channel-artifacts
  "${DC[@]}" up -d "${CAS[@]}"
  for org in comite universidad observadores orderer; do
    esperar_archivo "organizations/fabric-ca/$org/ca-cert.pem"
  done
  echo "CAs iniciadas (certificados raíz generados)"

  echo ">>> 2/4 Identidades (register + enroll)"
  "${DC[@]}" run --rm -T ca-cliente bash /work/network/scripts/registerEnroll.sh

  echo ">>> 3/4 Orderers Raft, peers y cli"
  "${DC[@]}" up -d "${NODOS[@]}"
  sleep 5
  docker ps --filter "network=votacion_net" --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'

  echo ">>> 4/4 Canal"
  docker exec cli bash /work/network/scripts/crearCanal.sh

  echo ">>> Líder Raft (logs de los orderers)"
  for o in orderer1 orderer2 orderer3; do
    docker logs "$o.example.com" 2>&1 | grep -E "Raft leader changed|became leader|elected leader" | tail -n 2 | sed "s/^/[$o] /" || true
  done
}

bajar() {
  echo ">>> Deteniendo contenedores y eliminando volúmenes de la red"
  "${DC[@]}" --profile herramientas down -v --remove-orphans || true
  echo ">>> Eliminando contenedores e imágenes de chaincode (dev-peer*)"
  docker ps -aq --filter "name=dev-peer" | xargs -r docker rm -f
  docker images -q --filter "reference=dev-peer*" | xargs -r docker rmi -f
  echo ">>> Eliminando material criptográfico y artefactos generados"
  rm -rf organizations/peerOrganizations organizations/ordererOrganizations \
         organizations/fabric-ca/comite organizations/fabric-ca/universidad \
         organizations/fabric-ca/observadores organizations/fabric-ca/orderer \
         channel-artifacts
  echo "Red eliminada."
}

# Tolerancia a fallas de Raft: detiene al líder, verifica la elección de uno nuevo,
# envía una transacción y reincorpora al nodo caído.
prueba_raft() {
  lider_actual() {
    local o
    for o in orderer1 orderer2 orderer3; do
      docker inspect -f '{{.State.Running}}' "$o.example.com" 2>/dev/null | grep -q true || continue
      docker logs "$o.example.com" 2>&1 | grep "Raft leader changed" | tail -n1 | sed -E 's/.*-> ([0-9]+).*/\1/'
      return
    done
  }
  local L; L=$(lider_actual)
  [ -n "$L" ] || { echo "No se pudo determinar el líder Raft"; return 1; }
  echo ">>> Líder Raft actual: orderer${L} (los otros dos son seguidores)"
  for o in orderer1 orderer2 orderer3; do
    docker logs "$o.example.com" 2>&1 | grep "Raft leader changed" | tail -n1 | sed -r 's/\x1B\[[0-9;]*m//g' | sed "s/^/   [$o] /"
  done

  echo ">>> Deteniendo al líder: docker stop orderer${L}.example.com"
  docker stop "orderer${L}.example.com" >/dev/null
  echo ">>> Esperando la elección de un nuevo líder (ElectionTick 10 × TickInterval 500 ms ≈ 5 s)"
  sleep 12
  for o in orderer1 orderer2 orderer3; do
    [ "$o" = "orderer${L}" ] && continue
    docker logs --since 20s "$o.example.com" 2>&1 | grep -E "Raft leader changed|elected leader" | tail -n2 | sed -r 's/\x1B\[[0-9;]*m//g' | sed "s/^/   [$o] /"
  done
  local N; N=$(lider_actual)
  echo ">>> Nuevo líder: orderer${N}"

  local destino
  case "$N" in 1) destino=orderer1.example.com:7050 ;; 2) destino=orderer2.example.com:8050 ;; *) destino=orderer3.example.com:9050 ;; esac
  echo ">>> Transacción con solo 2 de 3 orderers activos (quórum = 2)"
  docker exec cli bash /work/network/scripts/transaccionPrueba.sh "$destino"

  echo ">>> Reincorporando orderer${L}"
  docker start "orderer${L}.example.com" >/dev/null
  sleep 10
  docker exec cli bash -c "source /work/network/scripts/entorno.sh >/dev/null; for n in 1 2 3; do usar_orderer_admin \$n; printf 'orderer%s ' \$n; osnadmin channel list --channelID \$CHANNEL_NAME -o \$OSN_ADMIN_ADDR --ca-file \$ORDERER_CA --client-cert \$OSN_ADMIN_CERT --client-key \$OSN_ADMIN_KEY 2>/dev/null | sed -n '/^{/,\$p' | jq -c '{status, consensusRelation, height}'; done"
  echo "El nodo reincorporado recupera los bloques que se ordenaron mientras estaba detenido (misma altura que los demás)."
}

estado() {
  echo ">>> Contenedores de la red"
  docker ps -a --filter "network=votacion_net" --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
  echo
  docker exec cli bash /work/network/scripts/estadoRed.sh
}

case "${1:-}" in
  up)        con_evidencia up levantar ;;
  chaincode) con_evidencia chaincode docker exec cli bash /work/network/scripts/desplegarChaincode.sh ;;
  estado)    con_evidencia estado estado ;;
  prueba-raft) con_evidencia prueba-raft prueba_raft ;;
  cli)       docker exec -it cli bash --rcfile /work/network/scripts/entorno.sh -i ;;
  down)      bajar ;;
  *)
    sed -n '3,14p' "$0"; exit 1 ;;
esac
