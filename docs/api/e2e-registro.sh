#!/bin/bash
# Recorrido end-to-end del ciclo de registro (Sprint 2)
API="http://localhost:3000/v1"
RV_LOG="${RV_LOG:-/tmp/rv-e2e.log}"
STAMP=$(date +%s)
EMAIL="mario.prueba.${STAMP}@ejemplo.mx"

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

# Las CURP de prueba son fijas y la columna es única. El índice único es PARCIAL
# (WHERE "deletedAt" IS NULL), así que una baja lógica libera el valor y la
# corrida anterior no bloquea a la siguiente.
limpiar_donador "MELM830514HJCNPR04"

say "1. Alta con datos válidos"
ALTA=$(curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d "{
  \"nombre\":\"MARIO\",\"apellido_pat\":\"MENDOZA\",\"apellido_mat\":\"LOPEZ\",
  \"fecha_nacimiento\":\"1983-05-14\",\"sexo_id\":1,\"curp\":\"MELM830514HJCNPR04\",
  \"email\":\"$EMAIL\",\"celular\":\"33-1234-5678\",\"estado_id\":1
}")
echo "$ALTA"
CODIGO=$(echo "$ALTA" | sed -n 's/.*"codigo_registro":"\([^"]*\)".*/\1/p')
DONADOR_ID=$(echo "$ALTA" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
echo "→ código=$CODIGO id=$DONADOR_ID"

say "2. Alta duplicada por correo (espera 409)"
curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d "{
  \"nombre\":\"MARIO\",\"apellido_pat\":\"MENDOZA\",\"apellido_mat\":\"LOPEZ\",
  \"fecha_nacimiento\":\"1983-05-14\",\"sexo_id\":1,\"curp\":\"MELM830514HJCNPR04\",
  \"email\":\"$EMAIL\"}"

say "3. Menor de 18 (espera 400 con mensaje explícito)"
curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d '{
  "nombre":"ANA","apellido_pat":"GOMEZ","apellido_mat":"RUIZ",
  "fecha_nacimiento":"2015-01-01","sexo_id":2,"curp":"GORA150101MJCMZN08",
  "email":"menor@ejemplo.mx"}'

say "4. Payload vacío (espera lista completa de errores, no el primero)"
curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d '{}'

say "5. CURP con sexo incoherente (espera 400)"
curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d "{
  \"nombre\":\"MARIO\",\"apellido_pat\":\"MENDOZA\",\"apellido_mat\":\"LOPEZ\",
  \"fecha_nacimiento\":\"1983-05-14\",\"sexo_id\":2,\"curp\":\"MELM830514HJCNPR04\",
  \"email\":\"otro.${STAMP}@ejemplo.mx\"}"

say "6. OTP incorrecto (espera 400)"
curl -s -X POST "$API/donadores/verify-otp" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"otp\":\"000000\"}"

say "7. OTP correcto (leído del log del servidor)"
OTP=$(grep "código para $EMAIL" "$RV_LOG" | tail -1 | sed 's/.*: //')
echo "→ OTP capturado del log: $OTP"
curl -s -X POST "$API/donadores/verify-otp" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"otp\":\"$OTP\"}"

say "8. Cuestionario de elegibilidad"
curl -s "$API/donadores/elegibilidad/cuestionario" | head -c 300

say "9. Elegibilidad — apto"
curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,
  \"respuestas\":{\"cancer_hematologico\":false,\"vih\":false,\"hepatitis_b_c\":false,
    \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
    \"embarazo\":false,\"cirugia_mayor\":false,\"tatuajes_perforacion\":false,
    \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false}}"

say "10. Elegibilidad — diferimiento temporal (tatuaje hace 2 meses → 12 meses)"
HACE2M=$(date -v-2m +%Y-%m-%d)
curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,
  \"respuestas\":{\"cancer_hematologico\":false,\"vih\":false,\"hepatitis_b_c\":false,
    \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
    \"embarazo\":false,\"cirugia_mayor\":false,\"tatuajes_perforacion\":true,
    \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false},
  \"fechas_evento\":{\"tatuajes_perforacion\":\"$HACE2M\"}}"

say "11. Diferimiento sin fecha del evento (espera 400 pidiendo la fecha)"
curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,
  \"respuestas\":{\"cancer_hematologico\":false,\"vih\":false,\"hepatitis_b_c\":false,
    \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
    \"embarazo\":false,\"cirugia_mayor\":true,\"tatuajes_perforacion\":false,
    \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false}}"

say "12. Elegibilidad — descarte permanente"
curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
  \"donador_id\":$DONADOR_ID,
  \"respuestas\":{\"cancer_hematologico\":true,\"vih\":false,\"hepatitis_b_c\":false,
    \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
    \"embarazo\":false,\"cirugia_mayor\":false,\"tatuajes_perforacion\":false,
    \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false}}"

say "13. Cuestionario incompleto (espera 400 con faltantes)"
curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' \
  -d "{\"donador_id\":$DONADOR_ID,\"respuestas\":{\"vih\":false}}"

say "14. Estatus público por código"
curl -s "$API/donadores/estatus/$CODIGO"

say "15. Estatus con código inexistente (espera 404)"
curl -s "$API/donadores/estatus/RVMX-AAAAAAAAAAAA"

echo
