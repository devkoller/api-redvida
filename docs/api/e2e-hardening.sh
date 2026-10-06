#!/bin/bash
# Endurecimiento HTTP (RV-8.6)
API="http://localhost:3000/v1"
PASS="RedVida.Pruebas.2026!"

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

say "1. Cabeceras de seguridad en la API"
curl -s -D - -o /dev/null "$API/health" \
  | grep -iE "content-security-policy|strict-transport|x-content-type|x-frame|referrer-policy|cross-origin|x-powered-by" \
  | sed 's/^/  /'

say "2. CSP propia para los archivos subidos (contenido de terceros)"
curl -s -D - -o /dev/null "http://localhost:3000/public/" \
  | grep -iE "content-security-policy|x-content-type" | sed 's/^/  /'
echo "  → 'sandbox' neutraliza un SVG con <script> aunque lograra subirse"

say "3. x-powered-by no se anuncia"
if curl -s -D - -o /dev/null "$API/health" | grep -qi "x-powered-by"; then
  echo "  PRESENTE — falla"
else
  echo "  ausente — correcto"
fi

say "4. Tope del cuerpo JSON (2 MB) y JSON malformado"
python3 -c "print('{\"descripcion\":\"' + 'A'*3000000 + '\"}')" > /tmp/rv-grande.json
printf "  cuerpo de 3 MB   → %s  (413: lo rechaza antes de mirarlo)\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/arco/solicitud" \
      -H 'Content-Type: application/json' --data-binary @/tmp/rv-grande.json)"
printf "  JSON malformado  → %s  (400, no 500: el servidor está bien)\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/arco/solicitud" \
      -H 'Content-Type: application/json' -d '{roto')"
rm -f /tmp/rv-grande.json

say "5. CORS restringido por whitelist"
echo "  whitelist configurada: $(grep '^CORS_WHITELIST' .env | cut -d= -f2)"
printf "  Origin ajeno            → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/health" -H 'Origin: https://sitio-ajeno.example')"
printf "  Origin de la whitelist  → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/health" -H 'Origin: http://localhost:5173')"
printf "  sin Origin (curl, sonda) → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/health")"

# 127.0.0.1 está en RATE_LIMIT_WHITELIST, así que desde local el limitador se
# salta por completo y no emite cabeceras. Se simula venir de fuera con
# X-Forwarded-For, que la app honra porque tiene `trust proxy` activo.
DESDE_FUERA='-H X-Forwarded-For:203.0.113.7'
limite() { curl -s -D - -o /dev/null "$API/health" $DESDE_FUERA "$@" \
  | grep -i "^ratelimit:" | tr -d '\r' | sed 's/.*limit=\([0-9]*\).*/\1/'; }

say "6. Límite diferenciado: anónimo vs autenticado"
TOKEN=$(token_de admin)
echo "  anónimo:     $(limite)"
echo "  autenticado: $(limite -H "Authorization: Bearer $TOKEN")"
echo "  → al autenticado se le cuenta por usuario, no por IP: varias personas"
echo "    del mismo hospital comparten salida a internet"

say "7. Un token con firma inválida NO consigue el límite holgado"
FALSO="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI5OTkiLCJ1c3VhcmlvIjoiaW52ZW50YWRvIn0.firma_falsa"
echo "  con token falsificado: $(limite -H "Authorization: Bearer $FALSO")"
echo "  → cae al límite anónimo: la firma se verifica antes de decidir"

say "8. Los límites estrechos de la superficie pública siguen vigentes"
grep -c "rateLimit({" src/modules/donadores/donadores.routes.ts src/modules/cumplimiento/arco.routes.ts \
  src/modules/admin/auth.routes.ts 2>/dev/null | sed 's/^/  limitadores propios en /'

echo
