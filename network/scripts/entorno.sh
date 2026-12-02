#!/usr/bin/env bash
# =============================================================================
# entorno.sh — Variables para operar la red desde el contenedor "cli".
# Uso:   source /work/network/scripts/entorno.sh
#        usar_org comite            # actúa como Admin de ComiteMSP contra peer0.comite
#        usar_org comite peer1      # mismo admin, contra peer1.comite
#        usar_org observadores      # actúa como Admin de ObservadoresMSP
# Equivale a los "export CORE_PEER_*" de los talleres (env-org1.sh).
# =============================================================================

export ORGS=/work/network/organizations
export FABRIC_CFG_PATH=/etc/hyperledger/fabric            # core.yaml del cliente peer
export CHANNEL_NAME=${CHANNEL_NAME:-canal-electoral}
export CC_NAME=${CC_NAME:-votacion}
export BLOQUE_CANAL=/work/network/channel-artifacts/${CHANNEL_NAME}.block

# Orderers y su CA TLS
export ORDERER_CA=$ORGS/ordererOrganizations/example.com/tlsca/tlsca.example.com-cert.pem
export ORDERER1=orderer1.example.com:7050
export ORDERER2=orderer2.example.com:8050
export ORDERER3=orderer3.example.com:9050

# CA TLS de cada organización de peers
export TLS_COMITE=$ORGS/peerOrganizations/comite.example.com/tlsca/tlsca.comite.example.com-cert.pem
export TLS_UNIVERSIDAD=$ORGS/peerOrganizations/universidad.example.com/tlsca/tlsca.universidad.example.com-cert.pem
export TLS_OBSERVADORES=$ORGS/peerOrganizations/observadores.example.com/tlsca/tlsca.observadores.example.com-cert.pem

# Opciones --peerAddresses de los tres peers endosantes
export PEER_COMITE="--peerAddresses peer0.comite.example.com:7051 --tlsRootCertFiles $TLS_COMITE"
export PEER_UNIVERSIDAD="--peerAddresses peer0.universidad.example.com:9051 --tlsRootCertFiles $TLS_UNIVERSIDAD"
export PEER_OBSERVADORES="--peerAddresses peer0.observadores.example.com:10051 --tlsRootCertFiles $TLS_OBSERVADORES"

usar_org() {
  local org=$1 peer=${2:-peer0} msp puerto
  case "$org" in
    comite)
      msp=ComiteMSP
      case "$peer" in peer0) puerto=7051 ;; peer1) puerto=8051 ;; *) echo "peer desconocido: $peer"; return 1 ;; esac ;;
    universidad)  msp=UniversidadMSP;  puerto=9051 ;;
    observadores) msp=ObservadoresMSP; puerto=10051 ;;
    *) echo "Organización desconocida: $org (comite|universidad|observadores)"; return 1 ;;
  esac
  local dominio="${org}.example.com"
  export CORE_PEER_TLS_ENABLED=true
  export CORE_PEER_LOCALMSPID=$msp
  export CORE_PEER_TLS_ROOTCERT_FILE=$ORGS/peerOrganizations/$dominio/tlsca/tlsca.$dominio-cert.pem
  export CORE_PEER_MSPCONFIGPATH=$ORGS/peerOrganizations/$dominio/users/Admin@$dominio/msp
  export CORE_PEER_ADDRESS=$peer.$dominio:$puerto
  echo "Actuando como Admin@$dominio ($msp) contra $CORE_PEER_ADDRESS"
}

# Cambia solo la identidad que firma (usuario de aplicación), manteniendo la org.
#   usar_usuario comite operador-comite | usar_usuario observadores observador1
usar_usuario() {
  local org=$1 usuario=$2
  usar_org "$org" >/dev/null || return 1
  export CORE_PEER_MSPCONFIGPATH=$ORGS/peerOrganizations/$org.example.com/users/$usuario@$org.example.com/msp
  echo "Firmando como $usuario@$org.example.com ($CORE_PEER_LOCALMSPID) contra $CORE_PEER_ADDRESS"
}

# Credenciales de administrador para la API osnadmin de cada orderer (TLS mutuo).
usar_orderer_admin() {
  local n=$1
  local dir=$ORGS/ordererOrganizations/example.com/orderers/orderer${n}.example.com/tls
  export OSN_ADMIN_CERT=$dir/server.crt
  export OSN_ADMIN_KEY=$dir/server.key
  case "$n" in 1) export OSN_ADMIN_ADDR=orderer1.example.com:7053 ;;
               2) export OSN_ADMIN_ADDR=orderer2.example.com:8053 ;;
               3) export OSN_ADMIN_ADDR=orderer3.example.com:9053 ;; esac
}
