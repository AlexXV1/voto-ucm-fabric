#!/usr/bin/env bash
# =============================================================================
# pruebaCli.sh — Verifica la política de endoso y los permisos desde la terminal
# (sin aplicación), con transacciones reales en canal-electoral.
#
#   A. Transacción con endoso de 2 de 3 organizaciones           → VALID
#   B. Transacción con endoso de 1 sola organización             → ENDORSEMENT_POLICY_FAILURE
#      (entra al bloque marcada como inválida; no cambia el world state)
#   C. Identidad sin rol "comite" (observador1) invoca CrearEleccion → rechazo del chaincode
#   D. Lectura desde el peer de otra organización                → mismo estado
# =============================================================================
set -uo pipefail
source /work/network/scripts/util.sh
source /work/network/scripts/entorno.sh >/dev/null
export FABRIC_LOGGING_SPEC=INFO   # muestra "committed with status (...)"

ahora=$(date +%s)
INICIO=$(date -u -d "@$((ahora + 3600))" +%Y-%m-%dT%H:%M:%SZ)
TERMINO=$(date -u -d "@$((ahora + 7200))" +%Y-%m-%dT%H:%M:%SZ)
META=$(echo -n "prueba-cli-$ahora" | sha256sum | cut -d' ' -f1)
CANDS='[{\"id\":\"L1\",\"nombre\":\"Lista Uno\"},{\"id\":\"L2\",\"nombre\":\"Lista Dos\"}]'
args() { echo "{\"function\":\"CrearEleccion\",\"Args\":[\"$1\",\"Prueba desde la CLI\",\"$CANDS\",\"$INICIO\",\"$TERMINO\",\"$META\"]}"; }

altura() { peer channel getinfo -c "$CHANNEL_NAME" 2>/dev/null | sed 's/^Blockchain info: //' | jq -r .height; }

titulo "A. Endoso de Comité + Universidad (2 de 3) firmado por operador-comite"
usar_usuario comite operador-comite
ID_A="CLI-$(date +%H%M%S)-A"
echo "Altura antes: $(altura)"
# shellcheck disable=SC2086
ejecutar peer chaincode invoke -o "$ORDERER1" --tls --cafile "$ORDERER_CA" -C "$CHANNEL_NAME" -n "$CC_NAME" \
  $PEER_COMITE $PEER_UNIVERSIDAD --waitForEvent -c "$(args "$ID_A")" 2>&1 | grep -E "committed with status|invoke successful|Error"
echo "Altura después: $(altura)"

titulo "B. Endoso de UNA sola organización (Comité): viola OutOf(2, …)"
ID_B="CLI-$(date +%H%M%S)-B"
# shellcheck disable=SC2086
ejecutar peer chaincode invoke -o "$ORDERER1" --tls --cafile "$ORDERER_CA" -C "$CHANNEL_NAME" -n "$CC_NAME" \
  $PEER_COMITE --waitForEvent -c "$(args "$ID_B")" 2>&1 | grep -E "committed with status|invoke successful|Error"
echo "Altura después: $(altura)  (el bloque se agregó, pero la transacción quedó inválida)"
paso "¿Existe la elección $ID_B en el world state?"
peer chaincode query -C "$CHANNEL_NAME" -n "$CC_NAME" -c "{\"Args\":[\"ConsultarEleccion\",\"$ID_B\"]}" 2>&1 | tail -n1

titulo "C. observador1 (ObservadoresMSP, rol=observador) intenta CrearEleccion"
usar_usuario observadores observador1
# shellcheck disable=SC2086
ejecutar peer chaincode invoke -o "$ORDERER1" --tls --cafile "$ORDERER_CA" -C "$CHANNEL_NAME" -n "$CC_NAME" \
  $PEER_OBSERVADORES $PEER_UNIVERSIDAD --waitForEvent -c "$(args "CLI-$(date +%H%M%S)-C")" 2>&1 | tail -n1

titulo "D. Lectura desde peer0.observadores (otra organización)"
usar_org observadores
ejecutar peer chaincode query -C "$CHANNEL_NAME" -n "$CC_NAME" -c "{\"Args\":[\"ConsultarEleccion\",\"$ID_A\"]}" | jq '{id, titulo, estado, creadaPor, txCreacion}'
