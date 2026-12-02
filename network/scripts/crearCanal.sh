#!/usr/bin/env bash
# =============================================================================
# crearCanal.sh — Crea "canal-electoral" y une a los 3 orderers y 4 peers.
# Se ejecuta dentro del contenedor "cli" (fabric-tools).
#
#   1. configtxgen  → bloque génesis del canal a partir del perfil CanalElectoral
#   2. osnadmin channel join (×3) → cada orderer Raft se une al canal
#   3. peer channel join (×4) → cada peer se une con el MISMO bloque génesis,
#      usando la identidad admin de su organización
#   4. Verificación: altura del canal en cada peer, estado en cada orderer,
#      peers ancla registrados en la configuración del canal
# =============================================================================
set -euo pipefail
source /work/network/scripts/util.sh
source /work/network/scripts/entorno.sh >/dev/null

mkdir -p /work/network/channel-artifacts

titulo "1. Bloque génesis del canal ${CHANNEL_NAME}"
FABRIC_CFG_PATH=/work/network/config ejecutar configtxgen \
  -profile CanalElectoral -channelID "$CHANNEL_NAME" -outputBlock "$BLOQUE_CANAL"
ok "Bloque génesis: ${BLOQUE_CANAL#/work/}"

titulo "2. Unir los orderers Raft al canal (Channel Participation API)"
for n in 1 2 3; do
  usar_orderer_admin "$n"
  ejecutar osnadmin channel join --channelID "$CHANNEL_NAME" --config-block "$BLOQUE_CANAL" \
    -o "$OSN_ADMIN_ADDR" --ca-file "$ORDERER_CA" --client-cert "$OSN_ADMIN_CERT" --client-key "$OSN_ADMIN_KEY"
done

paso "Esperando a que Raft elija líder y los 3 nodos queden activos"
estado_activo() {
  local n
  for n in 1 2 3; do
    usar_orderer_admin "$n"
    osnadmin channel list --channelID "$CHANNEL_NAME" -o "$OSN_ADMIN_ADDR" --ca-file "$ORDERER_CA" \
      --client-cert "$OSN_ADMIN_CERT" --client-key "$OSN_ADMIN_KEY" 2>/dev/null | grep -q '"status": "active"' || return 1
  done
}
reintentar 15 2 estado_activo || fallo "Los orderers no quedaron activos"
for n in 1 2 3; do
  usar_orderer_admin "$n"
  echo "orderer${n}:"
  osnadmin channel list --channelID "$CHANNEL_NAME" -o "$OSN_ADMIN_ADDR" --ca-file "$ORDERER_CA" \
    --client-cert "$OSN_ADMIN_CERT" --client-key "$OSN_ADMIN_KEY" | sed -n '/^{/,$p' | jq -c .
done
ok "Servicio de ordenamiento activo en el canal"

titulo "3. Unir los peers al canal"
unir_peer() {
  usar_org "$1" "$2"
  reintentar 5 3 ejecutar peer channel join -b "$BLOQUE_CANAL" || fallo "No se pudo unir $2.$1"
}
unir_peer comite peer0
unir_peer comite peer1
unir_peer universidad peer0
unir_peer observadores peer0

titulo "4. Verificación"
sleep 3
for par in "comite peer0" "comite peer1" "universidad peer0" "observadores peer0"; do
  # shellcheck disable=SC2086
  usar_org $par >/dev/null
  printf '%-40s ' "$CORE_PEER_ADDRESS"
  peer channel getinfo -c "$CHANNEL_NAME" 2>/dev/null | sed 's/^Blockchain info: //'
done

paso "Peers ancla registrados en la configuración del canal"
usar_org comite >/dev/null
peer channel fetch config /tmp/config_block.pb -o "$ORDERER1" -c "$CHANNEL_NAME" --tls --cafile "$ORDERER_CA" 2>/dev/null
configtxlator proto_decode --input /tmp/config_block.pb --type common.Block \
  | jq -c '.data.data[0].payload.data.config.channel_group.groups.Application.groups
           | to_entries[] | {org: .key, anchor: .value.values.AnchorPeers.value.anchor_peers}'
ok "Canal ${CHANNEL_NAME} creado: 3 orderers y 4 peers unidos"
