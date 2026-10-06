#!/bin/bash
# Recorrido de ingesta HLA y trazabilidad de muestra (Sprint 5)
API="http://localhost:3000/v1"
LOG=${LOG:-/tmp/rv-hla.log}
TMP=$(mktemp -d)

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

# --- Preparación: dos donadores elegibles (con consentimiento firmado) --------
prepara_donador() {
  local curp=$1 nombre=$2 apellido=$3 fecha=$4 email="hla.$(date +%s%N)@ejemplo.mx"
  limpiar_donador "$curp"
  local alta=$(curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d "{
    \"nombre\":\"$nombre\",\"apellido_pat\":\"$apellido\",\"apellido_mat\":\"LOPEZ\",
    \"fecha_nacimiento\":\"$fecha\",\"sexo_id\":1,\"curp\":\"$curp\",\"email\":\"$email\"}")
  local id=$(echo "$alta" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  local codigo=$(echo "$alta" | sed -n 's/.*"codigo_registro":"\([^"]*\)".*/\1/p')
  local otp=$(grep "código para $email" "$LOG" | tail -1 | sed 's/.*: //')
  curl -s -X POST "$API/donadores/verify-otp" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"otp\":\"$otp\"}" >/dev/null
  curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
    \"donador_id\":$id,
    \"respuestas\":{\"cancer_hematologico\":false,\"vih\":false,\"hepatitis_b_c\":false,
      \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
      \"embarazo\":false,\"cirugia_mayor\":false,\"tatuajes_perforacion\":false,
      \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false}}" >/dev/null
  local hash=$(curl -s "$API/consentimiento/vigente" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['hash'])")
  curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
    \"donador_id\":$id,\"version\":\"v1\",\"hash_documento\":\"$hash\",
    \"acepta\":true,\"acepta_aviso\":true}" >/dev/null
  echo "$codigo"
}

CODIGO1=$(prepara_donador "MELM830514HJCNPR04" "MARIO" "MENDOZA" "1983-05-14")
CODIGO2=$(prepara_donador "RALJ900722HJCMPN00" "JUAN" "RAMIREZ" "1990-07-22")
if [ -z "$CODIGO1" ] || [ -z "$CODIGO2" ]; then
  echo "ABORTA: falló la preparación de donadores (CODIGO1='$CODIGO1' CODIGO2='$CODIGO2')"
  exit 1
fi
echo "Preparados: $CODIGO1 · $CODIGO2"

say "1. CSV con una fila inválida → NO debe escribir nada"
cat > "$TMP/malo.csv" <<EOF
codigo_registro,locus,alelo_1,alelo_2,metodo,laboratorio,fecha
$CODIGO1,A,A*02:01,A*11:01,NGS,Lab Central,2026-07-15
$CODIGO1,B,B*07:02,B*ZZZZ,NGS,Lab Central,2026-07-15
$CODIGO1,C,C*07:01,C*07:02,NGS,Lab Central,2026-07-15
EOF
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/malo.csv" | python3 -m json.tool | head -25
echo "perfiles escritos: $(sqlq -t "SELECT COUNT(*) FROM rv_donador_hla WHERE codigo_registro='$CODIGO1';")"

say "2. CSV con código inexistente → error accionable"
# El laboratorio va como comentario variable para que el hash del archivo
# cambie en cada corrida y no choque con la idempotencia.
cat > "$TMP/fantasma.csv" <<EOF
codigo_registro,locus,alelo_1,alelo_2,laboratorio
RVMX-ZZZZZZZZZZZZ,A,A*02:01,A*11:01,Lab $(date +%s)
EOF
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/fantasma.csv" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print(d['estatus'],'|',d['detalle_errores'][0]['mensaje'])"

say "3. CSV con el mismo locus dos veces → contradicción"
cat > "$TMP/duplicado.csv" <<EOF
codigo_registro,locus,alelo_1,alelo_2
$CODIGO1,A,A*02:01,A*11:01
$CODIGO1,A,A*03:01,A*24:02
EOF
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/duplicado.csv" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print(d['estatus'],'|',d['detalle_errores'][0]['mensaje'])"

say "4. CSV válido con los 5 loci de 10/10 → donador pasa a 'disponible'"
cat > "$TMP/bueno.csv" <<EOF
codigo_registro,locus,alelo_1,alelo_2,metodo,laboratorio,fecha
$CODIGO1,A,HLA-A*02:01:01:01,A*11:01,NGS,Lab Central,15/07/2026
$CODIGO1,B,B*07:02,B*08:01,NGS,Lab Central,15/07/2026
$CODIGO1,C,Cw*07:01,C*07:02,NGS,Lab Central,15/07/2026
$CODIGO1,DRB1,DRB1*15:01,DRB1*03:01,NGS,Lab Central,15/07/2026
$CODIGO1,DQB1,DQB1*06:02,DQB1*02:01,NGS,Lab Central,15/07/2026
$CODIGO2,A,A*01:01,A*02:01,NGS,Lab Central,15/07/2026
EOF
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/bueno.csv" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('estatus:',d['estatus'],'| procesados:',d['procesados'],'| avanzaron a disponible:',d['donadores_actualizados'])"
echo "estatus de los donadores:"
sqlq -t "SELECT codigo_registro, estatus FROM rv_donador WHERE codigo_registro IN ('$CODIGO1','$CODIGO2') ORDER BY 1;"

say "5. Reintentar el MISMO archivo → 409 por idempotencia"
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/bueno.csv" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'])"

say "6. Perfil HLA del donador (solo datos genéticos)"
curl -s "$API/hla/donador/$CODIGO1" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('loci:',d['total_loci'],'| completo 10/10:',d['completo_10_10'],'| faltantes:',d['loci_faltantes'])
for p in d['perfiles']: print(f\"  {p['locus']:5} {p['alelo_1_raw']:18} {p['alelo_2_raw']:18} {p['resolucion']}\")"

say "7. GL String con ambigüedad → se preserva íntegra"
cat > "$TMP/gl.csv" <<EOF
codigo_registro,locus,alelo_1,alelo_2,gl_string,metodo
$CODIGO2,DPB1,,,DPB1*04:01/DPB1*04:02+DPB1*02:01,NGS
EOF
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/gl.csv" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('estatus:',d['estatus'],'| procesados:',d['procesados'])"
sqlq -t "SELECT locus, alelo_1_raw, alelo_2_raw, gl_string FROM rv_donador_hla WHERE codigo_registro='$CODIGO2' AND locus='DPB1';"

say "8. Captura manual de un locus"
curl -s -X POST "$API/hla/donador/$CODIGO2" -H 'Content-Type: application/json' \
  -d '{"locus":"B","alelo_1":"B*44:02","alelo_2":"B*35:01","metodo":"SSO","laboratorio":"Captura manual"}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('loci ahora:',d['total_loci'])"

say "9. Trazabilidad de muestra — registro de la toma"
FOLIO="M-$(date +%s)"
curl -s -X POST "$API/muestras" -H 'Content-Type: application/json' -d "{
  \"codigo_registro\":\"$CODIGO1\",\"folio_muestra\":\"$FOLIO\",
  \"tipo_muestra\":\"hisopo_bucal\",\"responsable_toma\":\"Enf. García\",
  \"laboratorio_destino\":\"Lab Central\"}" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('folio:',d['folio_muestra'],'| estatus:',d['estatus'])"

say "10. Transición inválida: tomada → procesada (espera 409)"
curl -s -X PATCH "$API/muestras/$FOLIO/estatus" -H 'Content-Type: application/json' \
  -d '{"estatus":"procesada"}' | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'])"

say "11. Cadena de custodia correcta: enviada → recibida → procesada"
for e in enviada recibida procesada; do
  curl -s -X PATCH "$API/muestras/$FOLIO/estatus" -H 'Content-Type: application/json' -d "{\"estatus\":\"$e\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print(f\"  {d['estatus_anterior']} → {d['estatus']}\")"
done

say "12. Rechazo sin motivo (espera 400)"
FOLIO2="M2-$(date +%s)"
curl -s -X POST "$API/muestras" -H 'Content-Type: application/json' -d "{
  \"codigo_registro\":\"$CODIGO2\",\"folio_muestra\":\"$FOLIO2\",\"tipo_muestra\":\"hisopo_bucal\"}" >/dev/null
curl -s -X PATCH "$API/muestras/$FOLIO2/estatus" -H 'Content-Type: application/json' \
  -d '{"estatus":"rechazada"}' | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'])"

say "13. Trazabilidad hacia atrás desde el perfil"
curl -s "$API/hla/donador/$CODIGO1/trazabilidad" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('perfiles:',len(d['perfiles']),'| muestras:',len(d['muestras']),'| lotes:',len(d['lotes']),'| trazabilidad completa:',d['trazabilidad_completa'])
for m in d['muestras']: print(f\"  muestra {m['folio_muestra']} · {m['tipo_muestra']} · {m['estatus']} · responsable: {m['responsable_toma']}\")
for l in d['lotes']: print(f\"  lote {l['id']} · {l['nombre_archivo']} · {l['formato']}\")"

say "14. Listado de lotes"
curl -s "$API/hla/lotes?limit=5" | python3 -c "
import sys,json
r=json.load(sys.stdin)
for l in r['data']: print(f\"  #{l['id']} {l['nombre_archivo']:20} {l['estatus']:12} {l['procesados']}/{l['total_registros']} errores={l['errores']}\")
print('total:',r['meta']['total'])"

rm -rf "$TMP"
echo
