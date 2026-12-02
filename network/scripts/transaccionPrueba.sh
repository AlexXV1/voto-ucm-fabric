#!/usr/bin/env bash
# transaccionPrueba.sh <orderer:puerto> — Crea una elección de prueba enviándola al
# orderer indicado (lo usa "red.sh prueba-raft" con el líder Raft detenido).
set -uo pipefail
source /work/network/scripts/util.sh
source /work/network/scripts/entorno.sh >/dev/null
export FABRIC_LOGGING_SPEC=INFO

ORDERER=${1:-$ORDERER2}
ahora=$(date +%s)
ID="RAFT-$(date +%H%M%S)"
INICIO=$(date -u -d "@$((ahora + 3600))" +%Y-%m-%dT%H:%M:%SZ)
TERMINO=$(date -u -d "@$((ahora + 7200))" +%Y-%m-%dT%H:%M:%SZ)
META=$(echo -n "$ID" | sha256sum | cut -d' ' -f1)
CANDS='[{\"id\":\"L1\",\"nombre\":\"Lista Uno\"},{\"id\":\"L2\",\"nombre\":\"Lista Dos\"}]'

usar_usuario comite operador-comite >/dev/null
echo "Enviando CrearEleccion $ID al orderer $ORDERER"
# shellcheck disable=SC2086
peer chaincode invoke -o "$ORDERER" --tls --cafile "$ORDERER_CA" -C "$CHANNEL_NAME" -n "$CC_NAME" \
  $PEER_COMITE $PEER_OBSERVADORES --waitForEvent \
  -c "{\"function\":\"CrearEleccion\",\"Args\":[\"$ID\",\"Prueba de tolerancia Raft\",\"$CANDS\",\"$INICIO\",\"$TERMINO\",\"$META\"]}" 2>&1 \
  | grep -E "committed with status|invoke successful|Error" | sed -E 's/payload:.*//'
usar_org comite >/dev/null
echo "Altura del canal: $(peer channel getinfo -c "$CHANNEL_NAME" 2>/dev/null | sed 's/^Blockchain info: //' | jq -r .height)"
