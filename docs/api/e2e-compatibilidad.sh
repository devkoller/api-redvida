#!/bin/bash
# Motor de compatibilidad y revelación auditada (Sprint 6)
API="http://localhost:3000/v1"
LOG=${LOG:-/tmp/rv-comp.log}
TMP=$(mktemp -d)

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

# --- Preparación: donadores con perfil HLA conocido ---------------------------
# Se construyen tres donadores contra un paciente de referencia:
#   idéntico  → 10/10
#   un mismatch en C → 9/10
#   baja resolución en A → debe marcarse como potencial
prepara() {
  local curp=$1 nombre=$2 apellido=$3 fecha=$4 email="comp.$(date +%s%N)@ejemplo.mx"
  limpiar_donador "$curp"
  local alta=$(curl -s -X POST "$API/donadores" -H 'Content-Type: application/json' -d "{
    \"nombre\":\"$nombre\",\"apellido_pat\":\"$apellido\",\"apellido_mat\":\"LOPEZ\",
    \"fecha_nacimiento\":\"$fecha\",\"sexo_id\":1,\"curp\":\"$curp\",\"email\":\"$email\"}")
  local id=$(echo "$alta" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  local codigo=$(echo "$alta" | sed -n 's/.*"codigo_registro":"\([^"]*\)".*/\1/p')
  local otp=$(grep "código para $email" "$LOG" | tail -1 | sed 's/.*: //')
  curl -s -X POST "$API/donadores/verify-otp" -H 'Content-Type: application/json' -d "{\"email\":\"$email\",\"otp\":\"$otp\"}" >/dev/null
  curl -s -X POST "$API/donadores/elegibilidad" -H 'Content-Type: application/json' -d "{
    \"donador_id\":$id,
    \"respuestas\":{\"cancer_hematologico\":false,\"vih\":false,\"hepatitis_b_c\":false,
      \"diabetes_insulina\":false,\"cardiopatia_severa\":false,\"drogas_intravenosas\":false,
      \"embarazo\":false,\"cirugia_mayor\":false,\"tatuajes_perforacion\":false,
      \"transfusion\":false,\"vacunas_recientes\":false,\"tratamiento_dental\":false}}" >/dev/null
  local hash=$(curl -s "$API/consentimiento/vigente" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['hash'])")
  curl -s -X POST "$API/consentimiento/aceptar" -H 'Content-Type: application/json' -d "{
    \"donador_id\":$id,\"version\":\"v1\",\"hash_documento\":\"$hash\",\"acepta\":true,\"acepta_aviso\":true}" >/dev/null
  echo "$codigo"
}

IDENTICO=$(prepara "MELM830514HJCNPR04" "MARIO" "MENDOZA" "1983-05-14")
MISMATCH=$(prepara "RALJ900722HJCMPN00" "JUAN" "RAMIREZ" "1990-07-22")
BAJARES=$(prepara "SALP950310HJCNPD09" "PEDRO" "SANCHEZ" "1995-03-10")

if [ -z "$IDENTICO" ] || [ -z "$MISMATCH" ] || [ -z "$BAJARES" ]; then
  echo "ABORTA: falló la preparación ($IDENTICO / $MISMATCH / $BAJARES)"; exit 1
fi
echo "Donadores: idéntico=$IDENTICO  mismatch=$MISMATCH  bajaRes=$BAJARES"

cat > "$TMP/perfiles.csv" <<EOF
codigo_registro,locus,alelo_1,alelo_2,metodo,laboratorio,fecha
$IDENTICO,A,A*02:01,A*11:01,NGS,Lab $(date +%s),2026-07-15
$IDENTICO,B,B*07:02,B*08:01,NGS,Lab,2026-07-15
$IDENTICO,C,C*07:01,C*07:02,NGS,Lab,2026-07-15
$IDENTICO,DRB1,DRB1*15:01,DRB1*03:01,NGS,Lab,2026-07-15
$IDENTICO,DQB1,DQB1*06:02,DQB1*02:01,NGS,Lab,2026-07-15
$MISMATCH,A,A*02:01,A*11:01,NGS,Lab,2026-07-15
$MISMATCH,B,B*07:02,B*08:01,NGS,Lab,2026-07-15
$MISMATCH,C,C*07:01,C*03:04,NGS,Lab,2026-07-15
$MISMATCH,DRB1,DRB1*15:01,DRB1*03:01,NGS,Lab,2026-07-15
$MISMATCH,DQB1,DQB1*06:02,DQB1*02:01,NGS,Lab,2026-07-15
$BAJARES,A,A*02,A*11,SSO,Lab,2026-07-15
$BAJARES,B,B*07:02,B*08:01,SSO,Lab,2026-07-15
$BAJARES,C,C*07:01,C*07:02,SSO,Lab,2026-07-15
$BAJARES,DRB1,DRB1*15:01,DRB1*03:01,SSO,Lab,2026-07-15
$BAJARES,DQB1,DQB1*06:02,DQB1*02:01,SSO,Lab,2026-07-15
EOF
curl -s -X POST "$API/hla/lotes" -F "archivo=@$TMP/perfiles.csv" \
  | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('lote:',d['estatus'],'| perfiles:',d['procesados'])"

PACIENTE='{"A":["02:01","11:01"],"B":["07:02","08:01"],"C":["07:01","07:02"],"DRB1":["15:01","03:01"],"DQB1":["06:02","02:01"]}'

say "1. Búsqueda 10/10 — resultados ordenados por grado"
BUSQUEDA=$(curl -s -X POST "$API/compatibilidad/buscar" -H 'Content-Type: application/json' \
  -d "{\"hla_paciente\":$PACIENTE,\"criterio\":\"10/10\",\"puntaje_minimo\":8,\"referencia_caso\":\"CASO-DEMO\"}")
echo "$BUSQUEDA" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('evaluados:',d['donadores_evaluados'],'| resultados:',d['total_resultados'],'| duración:',d['duracion_ms'],'ms')
for r in d['resultados']:
    marca=' ⚠ requiere confirmación' if r['requiere_confirmacion'] else ''
    print(f\"  {r['codigo_registro']}  {r['grado']}  edad={r['edad_donador']}{marca}\")
    for loc in r['detalle']:
        mm=f\"  mismatch: paciente {loc['mismatch']['paciente']} vs donador {loc['mismatch']['donador']}\" if loc.get('mismatch') else ''
        print(f\"      {loc['locus']:5} {loc['match']}/2  {loc['tipo']}{mm}\")"
BUSQUEDA_ID=$(echo "$BUSQUEDA" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['busqueda_id'])")

say "2. La búsqueda quedó registrada con sus resultados"
sqlq -t "SELECT b.id, b.criterio, b.total_resultados, b.mejor_grado, COUNT(r.id) AS resultados_guardados
  FROM rv_busqueda b LEFT JOIN rv_busqueda_resultado r ON r.busqueda_id=b.id
  WHERE b.id=$BUSQUEDA_ID GROUP BY b.id, b.criterio, b.total_resultados, b.mejor_grado;"

say "3. Criterio 8/8 (sin DQB1) — el máximo baja a 8"
curl -s -X POST "$API/compatibilidad/buscar" -H 'Content-Type: application/json' \
  -d "{\"hla_paciente\":$PACIENTE,\"criterio\":\"8/8\",\"puntaje_minimo\":7}" \
  | python3 -c "
import sys,json
for r in json.load(sys.stdin)['data']['resultados']: print(f\"  {r['codigo_registro']}  {r['grado']}\")"

say "4. Paciente sin coincidencias → lista vacía, no error"
curl -s -X POST "$API/compatibilidad/buscar" -H 'Content-Type: application/json' \
  -d '{"hla_paciente":{"A":["68:01","69:01"],"B":["57:01","58:01"],"C":["06:02","12:03"],"DRB1":["07:01","11:01"],"DQB1":["03:03","03:01"]},"criterio":"10/10","puntaje_minimo":8}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('resultados:',d['total_resultados'])"

say "5. HLA de paciente vacío → 400"
curl -s -X POST "$API/compatibilidad/buscar" -H 'Content-Type: application/json' \
  -d '{"hla_paciente":{},"criterio":"10/10"}' | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'])"

say "6. Revelar sin justificación suficiente → 400"
curl -s -X POST "$API/compatibilidad/revelar/$IDENTICO" -H 'Content-Type: application/json' \
  -d '{"justificacion":"porque si"}' | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'][:90])"

say "7. Revelar con justificación válida → 201 y queda auditado"
curl -s -X POST "$API/compatibilidad/revelar/$IDENTICO" -H 'Content-Type: application/json' \
  -d "{\"justificacion\":\"Paciente pediátrico con leucemia mieloide aguda en protocolo de trasplante, caso CASO-DEMO. Se requiere contacto para estudio confirmatorio.\",\"busqueda_id\":$BUSQUEDA_ID,\"referencia_caso\":\"CASO-DEMO\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('revelado:',d['nombre'],d['apellido_pat'],'| registrada:',d['revelacion_registrada'])"

say "8. La revelación quedó en rv_revelacion (tabla inmutable)"
sqlq -t "SELECT TOP 1 codigo_registro, referencia_caso, LEN(justificacion) AS chars FROM rv_revelacion ORDER BY id DESC;"
echo "intento de alterar la justificación:"
sqlq "UPDATE rv_revelacion SET justificacion='alterada' WHERE id=(SELECT MAX(id) FROM rv_revelacion);" 2>&1 | head -2

say "9. Revelar un donador con datos bloqueados → 403"
sqlq -q "UPDATE rv_donador SET ciclo_dato='bloqueado', fecha_bloqueo=SYSDATETIMEOFFSET() WHERE codigo_registro='$BAJARES';" >/dev/null
curl -s -X POST "$API/compatibilidad/revelar/$BAJARES" -H 'Content-Type: application/json' \
  -d '{"justificacion":"Justificación suficientemente larga para pasar la validación de longitud."}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'][:80])"

say "10. El donador bloqueado ya no aparece en las búsquedas"
curl -s -X POST "$API/compatibilidad/buscar" -H 'Content-Type: application/json' \
  -d "{\"hla_paciente\":$PACIENTE,\"criterio\":\"10/10\",\"puntaje_minimo\":8}" \
  | python3 -c "
import sys,json
codigos=[r['codigo_registro'] for r in json.load(sys.stdin)['data']['resultados']]
print('  resultados:',codigos)
print('  ¿aparece el bloqueado?','SÍ — FALLA' if '$BAJARES' in codigos else 'no — correcto')"

say "11. Historial de búsquedas"
curl -s "$API/compatibilidad/historial?limit=3" | python3 -c "
import sys,json
r=json.load(sys.stdin)
for b in r['data']: print(f\"  #{b['id']} {b['criterio']:6} resultados={b['total_resultados']} mejor={b['mejor_grado']} caso={b['referencia_caso']}\")
print('  total:',r['meta']['total'])"

say "12. Dashboard"
curl -s "$API/admin/dashboard" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
k=d['kpis']
print(f\"  registrados={k['total_registrados']} elegibles={k['elegibles']} tipificados={k['tipificados']} disponibles={k['disponibles']}\")
print(f\"  cobertura: {d['cobertura_tipificacion']['completos']} completos ({d['cobertura_tipificacion']['porcentaje']}%)\")
print(f\"  búsquedas: {d['busquedas']['total']} · tasa de coincidencia {d['busquedas']['tasa_coincidencia']}%\")
print('  edad:',[f\"{x['rango']}={x['total']}\" for x in d['distribucion_edad']])"

say "13. Panel de donadores: listado y detalle"
curl -s "$API/admin/donadores?limit=3" | python3 -c "
import sys,json
r=json.load(sys.stdin)
for d in r['data']: print(f\"  {d['codigo_registro']} {d['estatus']:12} loci={d['loci_tipificados']}\")
print('  total:',r['meta']['total'])"
curl -s "$API/admin/donadores/$IDENTICO" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('  detalle:',d['donador']['codigo_registro'],'| elegibilidades:',len(d['elegibilidades']),'| consentimientos:',len(d['consentimientos']),'| HLA completo:',d['hla']['completo_10_10'])"

say "14. Suspender sin motivo → 400"
curl -s -X PATCH "$API/admin/donadores/$MISMATCH/estatus" -H 'Content-Type: application/json' \
  -d '{"estatus":"suspendido"}' | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['status'],'|',d['message'])"

rm -rf "$TMP"
echo
