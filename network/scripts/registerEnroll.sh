#!/usr/bin/env bash
# =============================================================================
# registerEnroll.sh — Crea las identidades de cada organización con su Fabric CA.
# Se ejecuta dentro del contenedor "ca-cliente" (imagen fabric-ca), en la red
# votacion_net, con la raíz del proyecto montada en /work.
#
# Para cada organización:
#   1. enroll del administrador de la CA (identidad bootstrap) → MSP de la organización
#   2. config.yaml con NodeOUs: el MSP clasifica cada certificado por su OU
#      (client, peer, admin, orderer)
#   3. register de nodos, administradores y usuarios de aplicación (con atributo "rol")
#   4. enroll de cada identidad: genera llave privada + certificado firmado (MSP local)
#      y, para los nodos, un segundo certificado con el perfil "tls"
#
# Los secretos de enrolamiento se generan al azar y se usan una sola vez: no se guardan.
# =============================================================================
set -euo pipefail
source /work/network/scripts/util.sh

ORGS=/work/network/organizations
: "${CA_ADMIN_USER:?Falta CA_ADMIN_USER}"
: "${CA_ADMIN_PASSWORD:?Falta CA_ADMIN_PASSWORD}"

secreto() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20; }

# Escribe msp/config.yaml (NodeOUs) apuntando al certificado raíz de la CA.
escribir_nodeous() {
  local msp_dir=$1
  local cacert
  cacert=$(ls "$msp_dir/cacerts" | head -n1)
  cat > "$msp_dir/config.yaml" <<EOF
NodeOUs:
  Enable: true
  ClientOUIdentifier:
    Certificate: cacerts/${cacert}
    OrganizationalUnitIdentifier: client
  PeerOUIdentifier:
    Certificate: cacerts/${cacert}
    OrganizationalUnitIdentifier: peer
  AdminOUIdentifier:
    Certificate: cacerts/${cacert}
    OrganizationalUnitIdentifier: admin
  OrdererOUIdentifier:
    Certificate: cacerts/${cacert}
    OrganizationalUnitIdentifier: orderer
EOF
}

# Espera a que la CA responda (getcainfo) antes de enrolar.
esperar_ca() {
  local url=$1 caname=$2 tlscert=$3
  paso "Esperando a la CA ${caname} (${url})"
  reintentar 20 3 fabric-ca-client getcainfo -u "$url" --caname "$caname" \
    --tls.certfiles "$tlscert" -H /tmp/cainfo-"$caname" >/dev/null \
    || fallo "La CA ${caname} no respondió"
  ok "CA ${caname} disponible"
}

# registrar <caname> <tls> <nombre> <secreto> <tipo> [atributos]
registrar() {
  local caname=$1 tls=$2 nombre=$3 sec=$4 tipo=$5 attrs=${6:-}
  local extra=()
  [ -n "$attrs" ] && extra=(--id.attrs "$attrs")
  # Se imprime el comando con el secreto oculto y luego se ejecuta el registro real.
  echo -e "${C_AMARILLO}\$ fabric-ca-client register --caname $caname --id.name $nombre --id.secret **** --id.type $tipo ${extra[*]:-}${C_RESET}"
  fabric-ca-client register --caname "$caname" --id.name "$nombre" --id.secret "$sec" \
    --id.type "$tipo" "${extra[@]}" --tls.certfiles "$tls"
}

# enrolar <host:port> <caname> <tls> <nombre> <secreto> <msp_destino> [args extra]
enrolar() {
  local hp=$1 caname=$2 tls=$3 nombre=$4 sec=$5 destino=$6; shift 6
  echo -e "${C_AMARILLO}\$ fabric-ca-client enroll -u https://${nombre}:****@${hp} --caname ${caname} -M ${destino#/work/} $*${C_RESET}"
  fabric-ca-client enroll -u "https://${nombre}:${sec}@${hp}" --caname "$caname" \
    -M "$destino" --tls.certfiles "$tls" "$@"
}

# Copia los archivos TLS con los nombres estándar que esperan peers y orderers.
ordenar_tls() {
  local dir=$1
  cp "$dir"/tlscacerts/* "$dir/ca.crt"
  cp "$dir"/signcerts/*  "$dir/server.crt"
  cp "$dir"/keystore/*   "$dir/server.key"
}

# -----------------------------------------------------------------------------
# Organización con peers
#   crear_org_peers <org> <puerto_ca> <peers...> -- <usuario:atributos ...>
# -----------------------------------------------------------------------------
crear_org_peers() {
  local org=$1 puerto=$2; shift 2
  local peers=() usuarios=()
  while [ $# -gt 0 ] && [ "$1" != "--" ]; do peers+=("$1"); shift; done
  [ "${1:-}" = "--" ] && shift
  usuarios=("$@")

  local dominio="${org}.example.com"
  local caname="ca-${org}"
  local hp="ca.${dominio}:${puerto}"
  local ORG_DIR="$ORGS/peerOrganizations/${dominio}"
  local TLS="$ORGS/fabric-ca/${org}/ca-cert.pem"

  titulo "Organización ${org} (${dominio})"
  esperar_ca "https://${hp}" "$caname" "$TLS"
  mkdir -p "$ORG_DIR"

  paso "1. Enrolar al administrador de la CA (identidad bootstrap) → MSP de la organización"
  export FABRIC_CA_CLIENT_HOME="$ORG_DIR"
  echo -e "${C_AMARILLO}\$ fabric-ca-client enroll -u https://${CA_ADMIN_USER}:****@${hp} --caname ${caname}${C_RESET}"
  fabric-ca-client enroll -u "https://${CA_ADMIN_USER}:${CA_ADMIN_PASSWORD}@${hp}" \
    --caname "$caname" --tls.certfiles "$TLS"

  paso "2. config.yaml con NodeOUs"
  escribir_nodeous "$ORG_DIR/msp"
  mkdir -p "$ORG_DIR/msp/tlscacerts" "$ORG_DIR/tlsca" "$ORG_DIR/ca"
  cp "$TLS" "$ORG_DIR/msp/tlscacerts/ca.crt"                       # CA TLS (para el MSP del canal)
  cp "$TLS" "$ORG_DIR/tlsca/tlsca.${dominio}-cert.pem"             # CA TLS (para clientes)
  cp "$TLS" "$ORG_DIR/ca/ca.${dominio}-cert.pem"                   # CA de identidades

  paso "3-4. Registrar y enrolar peers"
  for peer in "${peers[@]}"; do
    local sec; sec=$(secreto)
    local PEER_DIR="$ORG_DIR/peers/${peer}.${dominio}"
    registrar "$caname" "$TLS" "$peer" "$sec" peer
    enrolar "$hp" "$caname" "$TLS" "$peer" "$sec" "$PEER_DIR/msp" --csr.hosts "${peer}.${dominio}"
    cp "$ORG_DIR/msp/config.yaml" "$PEER_DIR/msp/config.yaml"
    enrolar "$hp" "$caname" "$TLS" "$peer" "$sec" "$PEER_DIR/tls" \
      --enrollment.profile tls --csr.hosts "${peer}.${dominio}" --csr.hosts localhost
    ordenar_tls "$PEER_DIR/tls"
    ok "${peer}.${dominio}: MSP y TLS listos"
  done

  paso "3-4. Registrar y enrolar al administrador de la organización"
  local sec_admin; sec_admin=$(secreto)
  registrar "$caname" "$TLS" "${org}admin" "$sec_admin" admin
  enrolar "$hp" "$caname" "$TLS" "${org}admin" "$sec_admin" "$ORG_DIR/users/Admin@${dominio}/msp"
  cp "$ORG_DIR/msp/config.yaml" "$ORG_DIR/users/Admin@${dominio}/msp/config.yaml"
  ok "Admin@${dominio} listo"

  if [ ${#usuarios[@]} -gt 0 ]; then
    paso "3-4. Registrar y enrolar usuarios de aplicación (tipo client, con atributo rol)"
    for entrada in "${usuarios[@]}"; do
      local nombre=${entrada%%:*} rol=${entrada#*:}
      local sec_u; sec_u=$(secreto)
      registrar "$caname" "$TLS" "$nombre" "$sec_u" client "rol=${rol}:ecert"
      enrolar "$hp" "$caname" "$TLS" "$nombre" "$sec_u" "$ORG_DIR/users/${nombre}@${dominio}/msp"
      cp "$ORG_DIR/msp/config.yaml" "$ORG_DIR/users/${nombre}@${dominio}/msp/config.yaml"
      ok "${nombre}@${dominio} listo (rol=${rol})"
    done
  fi
}

# -----------------------------------------------------------------------------
# Organización del servicio de ordenamiento (3 orderers Raft)
# -----------------------------------------------------------------------------
crear_org_orderer() {
  local hp="ca.orderer.example.com:9054" caname="ca-orderer"
  local ORG_DIR="$ORGS/ordererOrganizations/example.com"
  local TLS="$ORGS/fabric-ca/orderer/ca-cert.pem"

  titulo "Organización del servicio de ordenamiento (example.com)"
  esperar_ca "https://${hp}" "$caname" "$TLS"
  mkdir -p "$ORG_DIR"

  paso "1. Enrolar al administrador de la CA"
  export FABRIC_CA_CLIENT_HOME="$ORG_DIR"
  echo -e "${C_AMARILLO}\$ fabric-ca-client enroll -u https://${CA_ADMIN_USER}:****@${hp} --caname ${caname}${C_RESET}"
  fabric-ca-client enroll -u "https://${CA_ADMIN_USER}:${CA_ADMIN_PASSWORD}@${hp}" \
    --caname "$caname" --tls.certfiles "$TLS"

  paso "2. config.yaml con NodeOUs"
  escribir_nodeous "$ORG_DIR/msp"
  mkdir -p "$ORG_DIR/msp/tlscacerts" "$ORG_DIR/tlsca"
  cp "$TLS" "$ORG_DIR/msp/tlscacerts/tlsca.example.com-cert.pem"
  cp "$TLS" "$ORG_DIR/tlsca/tlsca.example.com-cert.pem"

  paso "3-4. Registrar y enrolar orderers"
  for o in orderer1 orderer2 orderer3; do
    local sec; sec=$(secreto)
    local O_DIR="$ORG_DIR/orderers/${o}.example.com"
    registrar "$caname" "$TLS" "$o" "$sec" orderer
    enrolar "$hp" "$caname" "$TLS" "$o" "$sec" "$O_DIR/msp" --csr.hosts "${o}.example.com"
    cp "$ORG_DIR/msp/config.yaml" "$O_DIR/msp/config.yaml"
    enrolar "$hp" "$caname" "$TLS" "$o" "$sec" "$O_DIR/tls" \
      --enrollment.profile tls --csr.hosts "${o}.example.com" --csr.hosts localhost
    ordenar_tls "$O_DIR/tls"
    mkdir -p "$O_DIR/msp/tlscacerts"
    cp "$O_DIR"/tls/tlscacerts/* "$O_DIR/msp/tlscacerts/tlsca.example.com-cert.pem"
    ok "${o}.example.com: MSP y TLS listos"
  done

  paso "3-4. Registrar y enrolar al administrador del ordenamiento"
  local sec_admin; sec_admin=$(secreto)
  registrar "$caname" "$TLS" ordereradmin "$sec_admin" admin
  enrolar "$hp" "$caname" "$TLS" ordereradmin "$sec_admin" "$ORG_DIR/users/Admin@example.com/msp"
  cp "$ORG_DIR/msp/config.yaml" "$ORG_DIR/users/Admin@example.com/msp/config.yaml"
  ok "Admin@example.com listo"
}

# -----------------------------------------------------------------------------
crear_org_peers comite        7054  peer0 peer1 -- operador-comite:comite mesa-digital:mesa
crear_org_peers universidad   8054  peer0
crear_org_peers observadores  10054 peer0       -- observador1:observador
crear_org_orderer

titulo "Identidades creadas"
cd "$ORGS"
ls -d peerOrganizations/*/peers/* peerOrganizations/*/users/* \
      ordererOrganizations/*/orderers/* ordererOrganizations/*/users/* | sort
