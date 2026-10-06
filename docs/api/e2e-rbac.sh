#!/bin/bash
# Autenticación y RBAC (Sprint 8) — matriz de rol contra endpoint
API="http://localhost:3000/v1"
PASS="RedVida.Pruebas.2026!"

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

# Ejecuta una petición con token y devuelve solo el código HTTP.
codigo() {
  local metodo=$1 ruta=$2 token=$3 cuerpo=${4:-}
  if [ -n "$cuerpo" ]; then
    curl -s -o /dev/null -w "%{http_code}" -X "$metodo" "$API$ruta" \
      -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$cuerpo"
  else
    curl -s -o /dev/null -w "%{http_code}" -X "$metodo" "$API$ruta" -H "Authorization: Bearer $token"
  fi
}

say "1. Rutas administrativas SIN token → 401"
for ruta in "/admin/donadores" "/admin/dashboard" "/hla/lotes" "/compatibilidad/historial" "/cms/paginas"; do
  printf "  %-28s %s\n" "$ruta" "$(curl -s -o /dev/null -w '%{http_code}' "$API$ruta")"
done

say "2. Rutas PÚBLICAS siguen abiertas (no deben pedir sesión)"
for ruta in "/health" "/catalogos/sexo" "/contenido/inicio" "/consentimiento/vigente" "/cumplimiento/aviso-privacidad" "/donadores/elegibilidad/cuestionario"; do
  printf "  %-40s %s\n" "$ruta" "$(curl -s -o /dev/null -w '%{http_code}' "$API$ruta")"
done

say "3. Login con credenciales incorrectas → 401"
curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d '{"usuario":"admin","password":"incorrecta"}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "4. Usuario inexistente → mismo mensaje (no permite enumerar cuentas)"
curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d '{"usuario":"noexiste","password":"loquesea"}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "5. Login correcto → token y permisos"
ADMIN=$(token_de admin)
curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"admin\",\"password\":\"$PASS\"}" \
  | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('  usuario:',d['usuario']['usuario'],'| roles:',d['usuario']['roles'],'| permisos:',len(d['usuario']['permisos']))"

say "6. MATRIZ rol × endpoint"
OPERADOR=$(token_de operador.prueba)
CLINICO=$(token_de clinico.prueba)
EDITOR=$(token_de editor.prueba)
PRIVACIDAD=$(token_de privacidad.prueba)
CONSULTA=$(token_de consulta.prueba)

REVELAR='{"justificacion":"Justificación suficientemente larga para superar el mínimo de veinte caracteres exigido."}'
BUSCAR='{"hla_paciente":{"A":["02:01","11:01"],"B":["07:02","08:01"],"C":["07:01","07:02"],"DRB1":["15:01","03:01"],"DQB1":["06:02","02:01"]},"criterio":"10/10"}'

printf "\n  %-34s %-7s %-9s %-9s %-8s %-11s %-9s\n" "endpoint" "admin" "operador" "clinico" "editor" "privacidad" "consulta"
printf "  %s\n" "$(printf '─%.0s' {1..92})"

fila() {
  local etiqueta=$1 metodo=$2 ruta=$3 cuerpo=${4:-}
  printf "  %-34s %-7s %-9s %-9s %-8s %-11s %-9s\n" "$etiqueta" \
    "$(codigo "$metodo" "$ruta" "$ADMIN" "$cuerpo")" \
    "$(codigo "$metodo" "$ruta" "$OPERADOR" "$cuerpo")" \
    "$(codigo "$metodo" "$ruta" "$CLINICO" "$cuerpo")" \
    "$(codigo "$metodo" "$ruta" "$EDITOR" "$cuerpo")" \
    "$(codigo "$metodo" "$ruta" "$PRIVACIDAD" "$cuerpo")" \
    "$(codigo "$metodo" "$ruta" "$CONSULTA" "$cuerpo")"
}

fila "GET /admin/donadores"      GET  "/admin/donadores"
fila "GET /admin/dashboard"      GET  "/admin/dashboard"
fila "GET /hla/lotes"            GET  "/hla/lotes"
fila "GET /muestras/donador/X"   GET  "/muestras/donador/RVMX-AAAAAAAAAAAA"
fila "POST /compatibilidad/buscar" POST "/compatibilidad/buscar" "$BUSCAR"
fila "POST /compat/revelar/X"    POST "/compatibilidad/revelar/RVMX-AAAAAAAAAAAA" "$REVELAR"
fila "GET /cms/paginas"          GET  "/cms/paginas"
fila "POST /cms/paginas/1/publicar" POST "/cms/paginas/1/publicar" '{}'

echo
echo "  401 sin sesión · 403 sin permiso · 200/201 permitido · 404 no existe (pero autorizado)"

say "7. LA PRUEBA CLAVE: un operador que llama a 'revelar' recibe 403"
curl -s -X POST "$API/compatibilidad/revelar/RVMX-AAAAAAAAAAAA" \
  -H "Authorization: Bearer $OPERADOR" -H 'Content-Type: application/json' -d "$REVELAR" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'],'|',d.get('cause'))"

say "8. El editor de contenido NO ve nada del padrón"
printf "  GET /admin/donadores  → %s\n" "$(codigo GET /admin/donadores "$EDITOR")"
printf "  GET /admin/dashboard  → %s\n" "$(codigo GET /admin/dashboard "$EDITOR")"
printf "  GET /hla/lotes        → %s\n" "$(codigo GET /hla/lotes "$EDITOR")"
printf "  GET /cms/paginas      → %s  (sí, es lo suyo)\n" "$(codigo GET /cms/paginas "$EDITOR")"

say "9. El intento denegado queda auditado"
sqlq "SELECT TOP 3 usuario_nombre, entidad_id AS permiso_requerido, ruta FROM rv_auditoria WHERE accion='acceso_denegado' ORDER BY id DESC;"

say "10. Rotación del refresh token"
LOGIN=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' -d "{\"usuario\":\"consulta.prueba\",\"password\":\"$PASS\"}")
R1=$(echo "$LOGIN" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['refresh_token'])")
R2=$(curl -s -X POST "$API/auth/refresh" -H 'Content-Type: application/json' -d "{\"refresh_token\":\"$R1\"}" \
     | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['refresh_token'])")
echo "  refresh rotado: ${R1:0:12}… → ${R2:0:12}…"

say "11. Reutilizar el refresh viejo → se revoca TODA la cadena"
curl -s -X POST "$API/auth/refresh" -H 'Content-Type: application/json' -d "{\"refresh_token\":\"$R1\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'][:80])"
echo "  y el refresh nuevo tampoco sirve ya:"
curl -s -X POST "$API/auth/refresh" -H 'Content-Type: application/json' -d "{\"refresh_token\":\"$R2\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('  ',d['status'],'|',d['message'][:80])"

say "12. Política de contraseña"
for p in "corta" "todominusculas1!" "Sin.Simbolos.123" "RedVida.Password.1!" "Larga.Y.Robusta.2026#"; do
  printf "  %-24s %s\n" "$p" "$(curl -s -X POST "$API/auth/validar-password" -H 'Content-Type: application/json' -d "{\"password\":\"$p\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('válida' if d['valida'] else ' | '.join(d['errores']))")"
done

say "13. Bloqueo tras 5 intentos fallidos"
for i in 1 2 3 4 5; do
  curl -s -o /dev/null -X POST "$API/auth/login" -H 'Content-Type: application/json' \
    -d '{"usuario":"consulta.prueba","password":"incorrecta"}'
done
curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"consulta.prueba\",\"password\":\"$PASS\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"
echo "  (se desbloquea para no dejar el entorno inservible)"
sqlq -q "UPDATE rv_usuario SET intentos_fallidos=0, bloqueado_hasta=NULL WHERE usuario='consulta.prueba';"

echo
