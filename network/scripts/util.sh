#!/usr/bin/env bash
# Utilidades comunes para los scripts que corren dentro de los contenedores.

C_RESET='\033[0m'; C_AZUL='\033[1;34m'; C_VERDE='\033[1;32m'; C_AMARILLO='\033[1;33m'; C_ROJO='\033[1;31m'

titulo()  { echo -e "\n${C_AZUL}==================== $* ====================${C_RESET}"; }
paso()    { echo -e "${C_AZUL}>>> $*${C_RESET}"; }
ok()      { echo -e "${C_VERDE}[OK] $*${C_RESET}"; }
aviso()   { echo -e "${C_AMARILLO}[AVISO] $*${C_RESET}"; }
fallo()   { echo -e "${C_ROJO}[ERROR] $*${C_RESET}" >&2; exit 1; }

# Muestra el comando antes de ejecutarlo (para que quede en la evidencia).
# Se imprime por stderr para no mezclarse con la salida que se procesa con jq.
ejecutar() {
  echo -e "${C_AMARILLO}\$ $*${C_RESET}" >&2
  "$@"
}

# Reintenta un comando hasta N veces con espera entre intentos.
reintentar() {
  local max=$1 espera=$2; shift 2
  local i=1
  until "$@"; do
    if [ "$i" -ge "$max" ]; then return 1; fi
    aviso "Intento $i/$max falló; reintentando en ${espera}s..."
    sleep "$espera"; i=$((i + 1))
  done
}
