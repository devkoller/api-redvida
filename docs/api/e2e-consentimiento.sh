#!/bin/bash
# Recorrido del consentimiento informado (Sprint 4)
API="http://localhost:3000/v1"
STAMP=$(date +%s)
EMAIL="firma.${STAMP}@ejemplo.mx"
LOG=${LOG:-/tmp/rv-c.log}

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

limpiar_donador "MELM830514HJCNPR04"

# --- Preparación: donador apto ------------------------------------------------
ALTA=$(curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d "{
  \"nombre\":\"MARIO\",\"apellido_pat\":\"MENDOZA\",\"apellido_mat\":\"LOPEZ\",
  \"fecha_nacimiento\":\"1983-05-14\",\"sexo_id\":1,\"curp\":\"MELM830514HJCNPR04\",
  \"email\":\"$EMAIL\"}")
DONADOR_ID=$(echo "$ALTA" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
CODIGO=$(echo "$ALTA" | sed -n 's/.*"codigo_registro":"\([^"]*\)".*/\1/p')
OTP=$(grep "código para $EMAIL" "$LOG" | tail -1 | sed 's/.*: //')
curl -s -X POST "$API/donadores/verify-otp" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"otp\":\"$OTP\"}" > /dev/null
curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,
  \"respuestas\":{\"cancer_hematologico\":false,\"vih\":false,\"hepatitis_b_c\":false,
    \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
    \"embarazo\":false,\"cirugia_mayor\":false,\"tatuajes_perforacion\":false,
    \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false}}" > /dev/null
echo "Preparado: donador $DONADOR_ID ($CODIGO), apto y verificado"

# --- Documento vigente --------------------------------------------------------
say "1. Documento vigente y su hash"
VIGENTE=$(curl -s "$API/consentimiento/vigente")
HASH=$(echo "$VIGENTE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['hash'])")
VERSION=$(echo "$VIGENTE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['version'])")
echo "version=$VERSION hash=$HASH"

# PNG mínimo válido de 1x1 como firma
FIRMA="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

say "2. Firmar con hash equivocado (espera 409: el documento cambió)"
curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,\"version\":\"$VERSION\",
  \"hash_documento\":\"0000000000000000000000000000000000000000000000000000000000000000\",
  \"acepta\":true,\"acepta_aviso\":true,\"firma_base64\":\"$FIRMA\"}"

say "3. Firmar sin aceptar el aviso de privacidad (espera 400)"
curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,\"version\":\"$VERSION\",\"hash_documento\":\"$HASH\",
  \"acepta\":true,\"acepta_aviso\":false,\"firma_base64\":\"$FIRMA\"}"

say "4. Firmar con 'acepta' como cadena en vez de booleano (espera 400)"
curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,\"version\":\"$VERSION\",\"hash_documento\":\"$HASH\",
  \"acepta\":\"true\",\"acepta_aviso\":true}"

say "5. Firma que no es un PNG (espera 400)"
curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,\"version\":\"$VERSION\",\"hash_documento\":\"$HASH\",
  \"acepta\":true,\"acepta_aviso\":true,\"firma_base64\":\"aGVsbG8gd29ybGQ=\"}"

say "6. Firma válida (espera 201)"
FIRMADO=$(curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,\"version\":\"$VERSION\",\"hash_documento\":\"$HASH\",
  \"acepta\":true,\"acepta_aviso\":true,\"firma_base64\":\"$FIRMA\"}")
echo "$FIRMADO"
CONSENT_ID=$(echo "$FIRMADO" | sed -n 's/.*"id":"\([0-9]*\)".*/\1/p')

say "7. Firmar de nuevo la misma versión (espera 409)"
curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,\"version\":\"$VERSION\",\"hash_documento\":\"$HASH\",
  \"acepta\":true,\"acepta_aviso\":true,\"firma_base64\":\"$FIRMA\"}"

say "8. Historial del donador"
curl -s "$API/consentimiento/$DONADOR_ID"

say "9. Estatus tras firmar (debe ser 'elegible')"
curl -s "$API/donadores/estatus/$CODIGO"

say "10. Descarga de la constancia"
curl -s -D /tmp/rv-pdf-headers.txt -o /tmp/rv-constancia.pdf "$API/consentimiento/constancia/$CONSENT_ID"
grep -i "content-type\|content-disposition" /tmp/rv-pdf-headers.txt
file /tmp/rv-constancia.pdf
echo "tamaño: $(wc -c < /tmp/rv-constancia.pdf) bytes"

say "11. Inmutabilidad: intento de UPDATE directo sobre rv_consentimiento"
sqlq "UPDATE rv_consentimiento SET hash_documento = 'alterado' WHERE id = $CONSENT_ID;" 2>&1 | head -3

echo
