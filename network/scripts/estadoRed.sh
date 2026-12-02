#!/usr/bin/env bash
# estadoRed.sh — Estado de canal, orderers y chaincode (se ejecuta en "cli").
set -uo pipefail
source /work/network/scripts/util.sh
source /work/network/scripts/entorno.sh >/dev/null

titulo "Altura del canal ${CHANNEL_NAME} en cada peer"
for par in "comite peer0" "comite peer1" "universidad peer0" "observadores peer0"; do
  # shellcheck disable=SC2086
  usar_org $par >/dev/null
  printf '%-40s ' "$CORE_PEER_ADDRESS"
  peer channel getinfo -c "$CHANNEL_NAME" 2>&1 | sed 's/^Blockchain info: //' | tail -n1
done

titulo "Orderers (Channel Participation API)"
for n in 1 2 3; do
  usar_orderer_admin "$n"
  printf 'orderer%s  ' "$n"
  osnadmin channel list --channelID "$CHANNEL_NAME" -o "$OSN_ADMIN_ADDR" --ca-file "$ORDERER_CA" \
    --client-cert "$OSN_ADMIN_CERT" --client-key "$OSN_ADMIN_KEY" 2>&1 | sed -n '/^{/,$p' | jq -c . 2>/dev/null || echo "(sin respuesta)"
done

titulo "Chaincode instalado por peer"
for par in "comite peer0" "comite peer1" "universidad peer0" "observadores peer0"; do
  # shellcheck disable=SC2086
  usar_org $par >/dev/null
  printf '%-40s ' "$CORE_PEER_ADDRESS"
  r=$(peer lifecycle chaincode queryinstalled --output json 2>/dev/null | jq -r '[.installed_chaincodes[]?.label] | join(", ")')
  echo "${r:-(ninguno)}"
done

titulo "Chaincode confirmado (commit) en el canal"
usar_org comite >/dev/null
peer lifecycle chaincode querycommitted -C "$CHANNEL_NAME" 2>&1 | tail -n +1
