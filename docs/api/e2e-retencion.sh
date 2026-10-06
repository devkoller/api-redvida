#!/bin/bash
# Retención y ciclo de vida del dato (RV-8.8)
#
# Lo que se comprueba: no se puede suprimir nada sin haberlo simulado antes, y
# lo que se aplica es exactamente lo que se revisó.
API="http://localhost:3000/v1"
PASS="RedVida.Pruebas.2026!"

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"
json() { python3 -c "import sys,json;$1" 2>/dev/null; }

ADMIN=$(token_de admin)

# El entorno es reciente y nada ha vencido todavía, así que la prueba no
# demostraría nada. Se siembran sesiones caducadas hace medio año —desechables,
# con un hash reconocible— para que la rutina tenga algo real que procesar.
sqlq -q "
  DELETE FROM rv_usuario_sesion WHERE refresh_token_hash LIKE 'prueba-retencion-%';
  INSERT INTO rv_usuario_sesion (usuario_id, refresh_token_hash, expira_en, revocada, createdAt)
  SELECT 1, 'prueba-retencion-' + CAST(n AS varchar(3)), DATEADD(MONTH, -6, SYSDATETIMEOFFSET()), 1, DATEADD(MONTH, -7, SYSDATETIMEOFFSET())
    FROM (VALUES (1),(2),(3),(4),(5),(6),(7)) g(n);"

say "1. Políticas configuradas y cuántos registros tiene vencidos cada una"
curl -s "$API/cumplimiento/retencion/politicas" -H "Authorization: Bearer $ADMIN" | json "
for p in json.load(sys.stdin)['data']:
    print('  #%d %-22s %3d meses  %-11s  candidatos: %-5d fundamento: %s' % (
        p['id'], p['entidad'], p['periodo_meses'], p['accion_al_vencer'],
        p['candidatos'], 'confirmado' if p['fundamento_confirmado'] else 'POR DEFINIR'))"

say "2. Aplicar SIN simulación previa → se rechaza"
curl -s -X POST "$API/cumplimiento/retencion/aplicar" -H "Authorization: Bearer $ADMIN" \
  -H 'Content-Type: application/json' -d '{}' \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "3. Simular la política de sesiones vencidas (fundamento confirmado)"
SIM=$(curl -s -X POST "$API/cumplimiento/retencion/politicas/4/simular" \
  -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json')
echo "$SIM" | json "
d=json.load(sys.stdin)['data']
print('  simulacion_id:', d['simulacion_id'])
print('  acción:', d['politica']['accion'], '| afectados:', d['total_afectados'])
print('  aplicable:', d['aplicable'], '|', d['impedimento'] or 'sin impedimentos')
print('  huella:', d['huella'][:16] + '…')
for c in d['muestra'][:3]: print('    ', c['etiqueta'])"
SIM_ID=$(echo "$SIM" | json "print(json.load(sys.stdin)['data']['simulacion_id'])")

say "4. La simulación NO modificó nada"
sqlq "SELECT COUNT(*) AS sesiones_en_tabla FROM rv_usuario_sesion;"

say "5. Una política con el fundamento «por definir» se simula pero NO se aplica"
SIM2=$(curl -s -X POST "$API/cumplimiento/retencion/politicas/1/simular" \
  -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json')
echo "$SIM2" | json "
d=json.load(sys.stdin)['data']
print('  simulación de «%s»: %d afectados' % (d['politica']['entidad'], d['total_afectados']))
print('  fundamento:', d['politica']['fundamento_legal'])
print('  impedimento:', d['impedimento'])"
SIM2_ID=$(echo "$SIM2" | json "print(json.load(sys.stdin)['data']['simulacion_id'])")
curl -s -X POST "$API/cumplimiento/retencion/aplicar" -H "Authorization: Bearer $ADMIN" \
  -H 'Content-Type: application/json' -d "{\"simulacion_id\":$SIM2_ID}" \
  | json "d=json.load(sys.stdin);print(' →',d['status'],'|',d['message'])"

say "6. Aplicar la política simulada en el paso 3"
ANTES=$(sqlq -t "SELECT COUNT(*) FROM rv_usuario_sesion;")
curl -s -X POST "$API/cumplimiento/retencion/aplicar" -H "Authorization: Bearer $ADMIN" \
  -H 'Content-Type: application/json' -d "{\"simulacion_id\":$SIM_ID}" \
  | json "
d=json.load(sys.stdin)
if d['status']==200:
    r=d['data']; print('  %s → %s: %d registros' % (r['politica'], r['accion'], r['afectados']))
else:
    print(' ', d['status'],'|',d['message'])"
DESPUES=$(sqlq -t "SELECT COUNT(*) FROM rv_usuario_sesion;")
echo "  sesiones en tabla: $ANTES → $DESPUES"

say "7. Reutilizar la MISMA simulación → el conjunto ya cambió, se detiene"
curl -s -X POST "$API/cumplimiento/retencion/aplicar" -H "Authorization: Bearer $ADMIN" \
  -H 'Content-Type: application/json' -d "{\"simulacion_id\":$SIM_ID}" \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message']);print('  detalle:',d.get('cause'))"

say "8. La base impide una ejecución real sin simulación de origen"
sqlq \
  "INSERT INTO rv_retencion_ejecucion (politica_id, simulacion, huella, total_afectados)
   VALUES (4, 0, 'huella_inventada', 999);" 2>&1 | head -2 | sed 's/^/  /'
echo "  → ck_rv_retencion_ejecucion_origen: ni por SQL directo"

say "9. Historial de corridas"
curl -s "$API/cumplimiento/retencion/historial" -H "Authorization: Bearer $ADMIN" | json "
for e in json.load(sys.stdin)['data'][:6]:
    tipo = 'SIMULACIÓN' if e['simulacion'] else 'REAL      '
    origen = ('← sim #%s' % e['simulacion_id']) if e['simulacion_id'] else ''
    print('  #%-4s %s %-22s %-11s %4d registros  %s' % (
        e['id'], tipo, e['entidad'], e['accion'], e['total_afectados'], origen))"

say "10. Todo quedó auditado"
sqlq "SELECT TOP 4 usuario_nombre, accion, datos_despues AS detalle
                      FROM rv_auditoria WHERE accion LIKE 'retencion_%'
                     ORDER BY id DESC;"

echo
