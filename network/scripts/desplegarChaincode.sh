#!/usr/bin/env bash
# =============================================================================
# desplegarChaincode.sh — Ciclo de vida del chaincode "votacion" (Fabric 2.x),
# paso a paso y a mano (sin network.sh deployCC), para dejar evidencia de cada etapa.
# Se ejecuta dentro del contenedor "cli".
#
#   1. Empaquetar   peer lifecycle chaincode package           (local, sin red)
#   2. Instalar     peer lifecycle chaincode install           (peer0 de cada org)
#   3. Package ID   peer lifecycle chaincode queryinstalled
#   4. Aprobar      peer lifecycle chaincode approveformyorg   (cada organización)
#                   peer lifecycle chaincode checkcommitreadiness (tras cada aprobación)
#   5. Commit       peer lifecycle chaincode commit            (activa la definición en el canal)
#   6. Verificar    peer lifecycle chaincode querycommitted + consulta de prueba
#
# peer1.comite NO recibe el chaincode: queda como peer solo validador (committing).
#
# Variables (desde network/.env): CC_NAME, CC_VERSION, CC_SEQUENCE
# =============================================================================
set -euo pipefail
source /work/network/scripts/util.sh
source /work/network/scripts/entorno.sh >/dev/null

CC_NAME=${CC_NAME:-votacion}
CC_VERSION=${CC_VERSION:-1.0}
CC_SEQUENCE=${CC_SEQUENCE:-1}
CC_LABEL="${CC_NAME}_${CC_VERSION}"
CC_SRC=/work/chaincode/${CC_NAME}
CC_PKG=/work/network/channel-artifacts/${CC_LABEL}.tar.gz
# Política de endoso: firmas de peers de al menos 2 de las 3 organizaciones
CC_POLICY="OutOf(2,'ComiteMSP.peer','UniversidadMSP.peer','ObservadoresMSP.peer')"

ORDERER_OPTS=(-o "$ORDERER1" --tls --cafile "$ORDERER_CA")

titulo "Chaincode ${CC_NAME} · versión ${CC_VERSION} · secuencia ${CC_SEQUENCE}"
echo "Canal:              ${CHANNEL_NAME}"
echo "Código fuente:      ${CC_SRC#/work/}"
echo "Política de endoso: ${CC_POLICY}"

# -----------------------------------------------------------------------------
titulo "1. Empaquetar (no requiere organización ni red)"
[ -f "$CC_SRC/package.json" ] || fallo "No existe $CC_SRC/package.json"
ejecutar peer lifecycle chaincode package "$CC_PKG" --path "$CC_SRC" --lang node --label "$CC_LABEL"
ok "Paquete: ${CC_PKG#/work/} ($(du -h "$CC_PKG" | cut -f1))"
echo "Contenido del paquete (metadata.json + code.tar.gz; node_modules se excluye):"
tar -xzOf "$CC_PKG" metadata.json; echo
tar -xzOf "$CC_PKG" code.tar.gz | tar -tz | grep -v '/$' | sed 's/^/   /'
PACKAGE_ID=$(peer lifecycle chaincode calculatepackageid "$CC_PKG")
ok "Package ID calculado: ${PACKAGE_ID}"

# -----------------------------------------------------------------------------
titulo "2. Instalar en el peer0 de cada organización (el peer construye la imagen del chaincode)"
instalar() {
  usar_org "$1"
  if peer lifecycle chaincode queryinstalled --output json 2>/dev/null | jq -e --arg id "$PACKAGE_ID" \
       '.installed_chaincodes[]? | select(.package_id == $id)' >/dev/null; then
    aviso "Ya estaba instalado en $CORE_PEER_ADDRESS"
    return 0
  fi
  local inicio=$SECONDS
  ejecutar peer lifecycle chaincode install "$CC_PKG"
  ok "Instalado en $CORE_PEER_ADDRESS en $((SECONDS - inicio)) s"
}
instalar comite
instalar universidad
instalar observadores

# -----------------------------------------------------------------------------
titulo "3. Verificar el paquete instalado (queryinstalled)"
for org in comite universidad observadores; do
  usar_org "$org" >/dev/null
  printf '%-40s ' "$CORE_PEER_ADDRESS"
  peer lifecycle chaincode queryinstalled --output json | jq -r --arg id "$PACKAGE_ID" \
    '.installed_chaincodes[]? | select(.package_id == $id) | "Package ID: \(.package_id), Label: \(.label)"'
done
usar_org comite peer1 >/dev/null
printf '%-40s %s\n' "$CORE_PEER_ADDRESS" "$(peer lifecycle chaincode queryinstalled 2>&1 | tail -n1) ← solo validador"

# Si la secuencia ya está confirmada en el canal, no se vuelve a aprobar (sería un error).
usar_org comite >/dev/null
SEQ_ACTUAL=$(peer lifecycle chaincode querycommitted --channelID "$CHANNEL_NAME" --name "$CC_NAME" --output json 2>/dev/null \
  | jq -r '.sequence // 0' 2>/dev/null || echo 0)
YA_CONFIRMADO=false
if [ "${SEQ_ACTUAL:-0}" -ge "$CC_SEQUENCE" ]; then
  YA_CONFIRMADO=true
  aviso "La secuencia ${SEQ_ACTUAL} ya está confirmada en el canal: se omiten aprobación y commit."
fi

# -----------------------------------------------------------------------------
titulo "4. Aprobar la definición, una organización a la vez"
aprobar() {
  if [ "$YA_CONFIRMADO" = true ]; then return 0; fi
  usar_org "$1"
  ejecutar peer lifecycle chaincode approveformyorg "${ORDERER_OPTS[@]}" \
    --channelID "$CHANNEL_NAME" --name "$CC_NAME" --version "$CC_VERSION" \
    --package-id "$PACKAGE_ID" --sequence "$CC_SEQUENCE" \
    --signature-policy "$CC_POLICY" --waitForEvent
  paso "checkcommitreadiness tras la aprobación de $CORE_PEER_LOCALMSPID"
  peer lifecycle chaincode checkcommitreadiness --channelID "$CHANNEL_NAME" --name "$CC_NAME" \
    --version "$CC_VERSION" --sequence "$CC_SEQUENCE" --signature-policy "$CC_POLICY" --output json | jq -c .
}
aprobar comite
aprobar universidad
aprobar observadores

# -----------------------------------------------------------------------------
titulo "5. Commit: activar la definición en el canal (lo envía una organización con endosos de las demás)"
usar_org comite
if [ "$YA_CONFIRMADO" = false ]; then
  # shellcheck disable=SC2086
  ejecutar peer lifecycle chaincode commit "${ORDERER_OPTS[@]}" \
    --channelID "$CHANNEL_NAME" --name "$CC_NAME" --version "$CC_VERSION" --sequence "$CC_SEQUENCE" \
    --signature-policy "$CC_POLICY" $PEER_COMITE $PEER_UNIVERSIDAD $PEER_OBSERVADORES --waitForEvent
fi

# -----------------------------------------------------------------------------
titulo "6. Verificar"
ejecutar peer lifecycle chaincode querycommitted --channelID "$CHANNEL_NAME" --name "$CC_NAME" --output json | jq .
paso "Esperando que el contenedor del chaincode responda (primera invocación)"
usar_org universidad >/dev/null
reintentar 10 3 peer chaincode query -C "$CHANNEL_NAME" -n "$CC_NAME" -c '{"Args":["ListarElecciones"]}' \
  || fallo "El chaincode no respondió"
ok "Chaincode ${CC_NAME} ${CC_VERSION} (secuencia ${CC_SEQUENCE}) activo en ${CHANNEL_NAME}"
