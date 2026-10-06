#!/bin/bash
# Helper compartido: obtiene un access token atravesando el segundo factor.
#
# Desde RV-8.3, los roles `admin` y `validador_clinico` tienen MFA obligatorio,
# así que su login ya no devuelve un token directamente. Los scripts de prueba
# usan esta función en vez de llamar a /auth/login a pelo.
#
# Se enrola sobre la marcha si hace falta —es lo mismo que haría una persona la
# primera vez— y genera el TOTP con la misma librería que el servidor. Así la
# batería se ejecuta contra el sistema real, con el MFA activo, en lugar de
# tener que desactivarlo para poder probar lo demás.
#
#   source "$(dirname "$0")/_sesion.sh"
#   TOKEN=$(token_de admin)

# Ejecuta SQL contra la base (SQL Server) usando scripts/sql.js. Sustituye a `psql`.
#   sqlq "SELECT ..."      tabla legible
#   sqlq -t "SELECT ..."   solo valores separados por |
#   sqlq -q "UPDATE ..."   sin salida
#   sqlq -x "SELECT ..."   una línea por columna
sqlq() { node "$(_raiz)/scripts/sql.js" "$@"; }

_API="${API:-http://localhost:3000/v1}"
_PASS="${PASS:-RedVida.Pruebas.2026!}"

# Raíz del proyecto, para poder cargar `otplib` desde node_modules.
#
# Se busca subiendo hasta encontrar package.json en vez de calcularla desde
# `BASH_SOURCE`: esa variable no existe en zsh, y al hacer `source` desde una
# shell zsh la ruta salía dos niveles por encima de donde debía.
_raiz() {
	local dir="${PWD}"
	while [ "$dir" != "/" ]; do
		[ -f "$dir/package.json" ] && [ -d "$dir/node_modules" ] && { echo "$dir"; return; }
		dir="$(dirname "$dir")"
	done
	echo "$PWD"
}
_DIR_SERVER="$(_raiz)"

_py() { python3 -c "import sys,json;$1" 2>/dev/null; }

# TOTP a partir de un secreto base32.
_totp() {
  (cd "$_DIR_SERVER" && node -e "
    const { generateSync } = require('otplib')
    console.log(generateSync({ secret: '$1' }))
  ")
}

token_de() {
  local usuario=$1
  local respuesta
  respuesta=$(curl -s -X POST "$_API/auth/login" -H 'Content-Type: application/json' \
    -d "{\"usuario\":\"$usuario\",\"password\":\"$_PASS\"}")

  local directo
  directo=$(echo "$respuesta" | _py "print(json.load(sys.stdin).get('data',{}).get('access_token',''))")
  if [ -n "$directo" ]; then echo "$directo"; return; fi

  # Sin token: o pide segundo factor, o falló el login.
  local mfa_token enrolado
  mfa_token=$(echo "$respuesta" | _py "print(json.load(sys.stdin).get('data',{}).get('mfa_token',''))")
  enrolado=$(echo "$respuesta" | _py "print(json.load(sys.stdin).get('data',{}).get('mfa_enrolado',''))")
  if [ -z "$mfa_token" ]; then echo ""; return; fi

  local secreto
  if [ "$enrolado" = "True" ]; then
    # Ya enrolado: el secreto se lee de la base, que es lo que en la vida real
    # tendría la aplicación del teléfono.
    secreto=$(sqlq -t \
      "SELECT mfa_secret FROM rv_usuario WHERE usuario='$usuario';" 2>/dev/null | tr -d ' ')
  else
    # Primer acceso de un rol con MFA obligatorio: se enrola con el mfa_token.
    secreto=$(curl -s -X POST "$_API/auth/mfa/enrolar" -H 'Content-Type: application/json' \
      -d "{\"mfa_token\":\"$mfa_token\"}" \
      | _py "print(json.load(sys.stdin).get('data',{}).get('secreto',''))")
    [ -z "$secreto" ] && { echo ""; return; }
    # Confirmar devuelve además la sesión completa.
    curl -s -X POST "$_API/auth/mfa/confirmar" -H 'Content-Type: application/json' \
      -d "{\"mfa_token\":\"$mfa_token\",\"codigo\":\"$(_totp "$secreto")\"}" \
      | _py "print(json.load(sys.stdin).get('data',{}).get('access_token',''))"
    return
  fi

  [ -z "$secreto" ] && { echo ""; return; }
  curl -s -X POST "$_API/auth/mfa/verificar" -H 'Content-Type: application/json' \
    -d "{\"mfa_token\":\"$mfa_token\",\"codigo\":\"$(_totp "$secreto")\"}" \
    | _py "print(json.load(sys.stdin).get('data',{}).get('access_token',''))"
}

# Índice ciego de un CURP.
#
# Desde RV-8.4 la columna `curp` está vacía: el valor vive cifrado y se busca
# por `curp_indice`, un HMAC con DATA_INDEX_KEY. Los scripts que limpian datos
# de prueba necesitan calcularlo igual que lo hace el servidor.
indice_de() {
	(cd "$_DIR_SERVER" && node -e "
		require('dotenv').config()
		const { createHmac } = require('crypto')
		process.stdout.write(
			createHmac('sha256', process.env.DATA_INDEX_KEY)
				.update('$1'.trim().toUpperCase()).digest('hex'))
	")
}

# Borra lógicamente los donadores de prueba con ese CURP.
limpiar_donador() {
	sqlq -q \
		"UPDATE rv_donador SET deletedAt = SYSDATETIMEOFFSET()
		  WHERE curp_indice = '$(indice_de "$1")' AND deletedAt IS NULL;" >/dev/null 2>&1
}
