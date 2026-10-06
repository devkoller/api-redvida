#!/bin/bash
# Segundo factor TOTP (RV-8.3)
API="http://localhost:3000/v1"
PASS="RedVida.Pruebas.2026!"

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"
json() { python3 -c "import sys,json;$1" 2>/dev/null; }

# Genera un TOTP a partir del secreto base32, sin depender del servidor.
totp() { node -e "
const { generateSync } = require('otplib')
console.log(generateSync({ secret: '$1' }))
"; }

# Se prueba con una cuenta sin MFA obligatorio para poder activarlo y quitarlo.
USUARIO=consulta.prueba
sqlq -q "UPDATE rv_usuario SET mfa_habilitado=0, mfa_secret=NULL,
                              mfa_codigos_respaldo=NULL, intentos_fallidos=0, bloqueado_hasta=NULL
                        WHERE usuario='$USUARIO';"

say "1. Login sin MFA: entra directo"
curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"$USUARIO\",\"password\":\"$PASS\"}" | json "
d=json.load(sys.stdin)['data']
print('  access_token:', 'sí' if d.get('access_token') else 'no', '| mfa_requerido:', d.get('mfa_requerido', False))"

TOKEN=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"$USUARIO\",\"password\":\"$PASS\"}" \
  | json "print(json.load(sys.stdin)['data']['access_token'])")

say "2. Estado inicial del segundo factor"
curl -s "$API/auth/mfa/estado" -H "Authorization: Bearer $TOKEN" | json "
d=json.load(sys.stdin)['data']
print('  habilitado:', d['habilitado'], '| obligatorio para su rol:', d['obligatorio'])"

say "3. Enrolamiento: se genera el secreto y el QR"
ENROL=$(curl -s -X POST "$API/auth/mfa/enrolar" -H "Authorization: Bearer $TOKEN")
echo "$ENROL" | json "
d=json.load(sys.stdin)['data']
print('  secreto:', d['secreto'][:8] + '…')
print('  uri:', d['uri'][:60] + '…')
print('  qr:', d['qr'][:40] + '…  (' + str(len(d['qr'])) + ' bytes de data URL)')"
SECRETO=$(echo "$ENROL" | json "print(json.load(sys.stdin)['data']['secreto'])")

say "4. Generar el QR NO activa el MFA todavía"
sqlq -t "SELECT 'mfa_habilitado=' + CAST(mfa_habilitado AS varchar(1)) FROM rv_usuario WHERE usuario='$USUARIO';" | sed 's/^/  /'
echo "  → quien cierre la pestaña a medias no se queda fuera de su cuenta"

say "5. Confirmar con un código incorrecto → se rechaza"
curl -s -X POST "$API/auth/mfa/confirmar" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"codigo":"000000"}' \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "6. Confirmar con el código real de la app"
CODIGO=$(totp "$SECRETO")
RESP=$(curl -s -X POST "$API/auth/mfa/confirmar" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "{\"codigo\":\"$CODIGO\"}")
echo "$RESP" | json "
d=json.load(sys.stdin)['data']
print('  códigos de respaldo entregados:', len(d['codigos_respaldo']))
print('  muestra:', ', '.join(d['codigos_respaldo'][:3]))"
RESPALDO=$(echo "$RESP" | json "print(json.load(sys.stdin)['data']['codigos_respaldo'][0])")

say "7. Los respaldos se guardan HASHEADOS, no en claro"
sqlq -t "SELECT mfa_codigos_respaldo FROM rv_usuario WHERE usuario='$USUARIO';" | sed 's/^/  respaldo en base (hashes, JSON): /'
echo "  entregado al usuario:  $RESPALDO"

say "8. Ahora el login pide el segundo factor"
LOGIN=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"$USUARIO\",\"password\":\"$PASS\"}")
echo "$LOGIN" | json "
d=json.load(sys.stdin)['data']
print('  mfa_requerido:', d.get('mfa_requerido'), '| enrolado:', d.get('mfa_enrolado'))
print('  access_token entregado:', 'SÍ — FALLA' if d.get('access_token') else 'no — correcto')
print('  mfa_token vigencia:', d.get('expira_en'))"
MFA_TOKEN=$(echo "$LOGIN" | json "print(json.load(sys.stdin)['data']['mfa_token'])")

say "9. El mfa_token NO sirve como token de acceso (audiencia distinta)"
printf "  GET /admin/donadores con mfa_token → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/admin/donadores" -H "Authorization: Bearer $MFA_TOKEN")"

say "10. Código incorrecto en el segundo paso"
curl -s -X POST "$API/auth/mfa/verificar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$MFA_TOKEN\",\"codigo\":\"123456\"}" \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "11. Código correcto → sesión completa"
curl -s -X POST "$API/auth/mfa/verificar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$MFA_TOKEN\",\"codigo\":\"$(totp "$SECRETO")\"}" | json "
d=json.load(sys.stdin)['data']
print('  access_token:', 'sí' if d.get('access_token') else 'NO — FALLA')
print('  usó respaldo:', d.get('mfa_uso_respaldo'), '| respaldos restantes:', d.get('mfa_respaldos_restantes'))"

say "12. Entrar con un CÓDIGO DE RESPALDO"
LOGIN2=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"$USUARIO\",\"password\":\"$PASS\"}")
MFA2=$(echo "$LOGIN2" | json "print(json.load(sys.stdin)['data']['mfa_token'])")
curl -s -X POST "$API/auth/mfa/verificar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$MFA2\",\"codigo\":\"$RESPALDO\"}" | json "
d=json.load(sys.stdin)['data']
print('  entró:', 'sí' if d.get('access_token') else 'no')
print('  usó respaldo:', d.get('mfa_uso_respaldo'), '| quedan:', d.get('mfa_respaldos_restantes'))"

say "13. El MISMO código de respaldo, otra vez → ya se consumió"
LOGIN3=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"$USUARIO\",\"password\":\"$PASS\"}")
MFA3=$(echo "$LOGIN3" | json "print(json.load(sys.stdin)['data']['mfa_token'])")
curl -s -X POST "$API/auth/mfa/verificar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$MFA3\",\"codigo\":\"$RESPALDO\"}" \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "14. Rol con MFA OBLIGATORIO que aún no se ha enrolado"
sqlq -q "UPDATE rv_usuario SET mfa_habilitado=0, mfa_secret=NULL,
                              mfa_codigos_respaldo=NULL WHERE usuario='admin';"
ADMIN_LOGIN=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"admin\",\"password\":\"$PASS\"}")
echo "$ADMIN_LOGIN" | json "
d=json.load(sys.stdin)['data']
print('  mfa_requerido:', d.get('mfa_requerido'), '| ya enrolado:', d.get('mfa_enrolado'))
print('  → el rol lo exige aunque no se haya enrolado, así que no recibe access_token')"
ADMIN_MFA=$(echo "$ADMIN_LOGIN" | json "print(json.load(sys.stdin)['data']['mfa_token'])")

say "15. Sin token de acceso, ¿cómo se enrola? Con el mfa_token del login"
echo "  (sin esta vía habría bloqueo mutuo: el login exige el factor que aún no existe)"
ENROL_ADMIN=$(curl -s -X POST "$API/auth/mfa/enrolar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$ADMIN_MFA\"}")
SEC_ADMIN=$(echo "$ENROL_ADMIN" | json "print(json.load(sys.stdin)['data']['secreto'])")
echo "  secreto emitido: ${SEC_ADMIN:0:8}…"
curl -s -X POST "$API/auth/mfa/confirmar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$ADMIN_MFA\",\"codigo\":\"$(totp "$SEC_ADMIN")\"}" | json "
d=json.load(sys.stdin)['data']
print('  respaldos entregados:', len(d['codigos_respaldo']))
print('  y además entra directo:', 'sí' if d.get('access_token') else 'NO — FALLA')"

say "16. Un rol con MFA obligatorio NO puede desactivarlo"
ADMIN_LOGIN2=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"usuario\":\"admin\",\"password\":\"$PASS\"}")
ADMIN_MFA2=$(echo "$ADMIN_LOGIN2" | json "print(json.load(sys.stdin)['data']['mfa_token'])")
ADMIN_TOKEN=$(curl -s -X POST "$API/auth/mfa/verificar" -H 'Content-Type: application/json' \
  -d "{\"mfa_token\":\"$ADMIN_MFA2\",\"codigo\":\"$(totp "$SEC_ADMIN")\"}" \
  | json "print(json.load(sys.stdin)['data']['access_token'])")
curl -s -X POST "$API/auth/mfa/desactivar" -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' -d "{\"codigo\":\"$(totp "$SEC_ADMIN")\"}" \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "17. Todo quedó auditado"
sqlq "SELECT TOP 6 usuario_nombre, accion, datos_despues
                      FROM rv_auditoria WHERE accion LIKE 'mfa%' OR accion LIKE 'login_mfa%'
                     ORDER BY id DESC;"

say "18. Se dejan las cuentas de prueba como estaban"
sqlq -q "UPDATE rv_usuario SET mfa_habilitado=0, mfa_secret=NULL,
                              mfa_codigos_respaldo=NULL WHERE usuario IN ('$USUARIO','admin');"
echo "  MFA desactivado en $USUARIO y admin"

echo
