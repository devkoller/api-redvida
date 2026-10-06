#!/bin/bash
# Derechos ARCO y revocación (RV-8.7)
#
# Criterio de aceptación del plan: revocar el consentimiento de un donador que
# aparecía como 10/10 en una búsqueda hace que desaparezca de esa búsqueda en la
# siguiente ejecución, y el evento queda auditado.
API="http://localhost:3000/v1"
PASS="RedVida.Pruebas.2026!"

say() { echo; echo "───── $1"; }
json() { python3 -c "import sys,json;$1" 2>/dev/null; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

# El donador de prueba y su correo registrado.
CODIGO=$(sqlq -t \
  "SELECT codigo_registro FROM rv_donador WHERE id=32 AND deletedAt IS NULL;")
EMAIL=$(sqlq -t "SELECT email FROM rv_donador WHERE id=32;")

BUSCAR='{"hla_paciente":{"A":["02:01","11:01"],"B":["07:02","08:01"],"C":["07:01","07:02"],"DRB1":["15:01","03:01"],"DQB1":["06:02","02:01"]},"criterio":"10/10"}'

# La prueba deja al donador dado de baja, así que se restaura antes de empezar.
# Sin esto la segunda ejecución partiría de un donador ya revocado y el "antes"
# no probaría nada.
sqlq -q "
  DELETE FROM rv_revocacion_consentimiento WHERE donador_id = 32;
  DELETE FROM rv_solicitud_arco WHERE donador_id = 32;
  UPDATE rv_donador SET estatus='disponible', ciclo_dato='activo',
                        motivo_baja=NULL, fecha_bloqueo=NULL WHERE id=32;
  UPDATE rv_donador_hla SET disponible=1 WHERE codigo_registro='$CODIGO';" 2>&1 | grep -v '^$'

say "0. Estado inicial del donador $CODIGO"
sqlq "SELECT estatus, ciclo_dato FROM rv_donador WHERE id=32;"

say "1. ANTES · el donador aparece en los resultados de la búsqueda"
CLINICO=$(token_de clinico.prueba)
curl -s -X POST "$API/compatibilidad/buscar" -H "Authorization: Bearer $CLINICO" \
  -H 'Content-Type: application/json' -d "$BUSCAR" \
  | json "
d=json.load(sys.stdin)['data']
for r in d['resultados']:
    print('  ', r['codigo_registro'], '->', r['grado'], '(puntaje', str(r['puntaje'])+'/'+str(r['maximo'])+')')
print('  total:', len(d['resultados']))"

say "2. Catálogo público de derechos"
curl -s "$API/arco/derechos" | json "
for x in json.load(sys.stdin)['data']: print('  ', x['clave'].ljust(15), x['titulo'])"

say "3. El titular presenta la revocación (formulario PÚBLICO, sin sesión)"
RESP=$(curl -s -X POST "$API/arco/solicitud" -H 'Content-Type: application/json' -d "{
  \"tipo\": \"revocacion\",
  \"solicitante_nombre\": \"Titular de Prueba\",
  \"solicitante_email\": \"$EMAIL\",
  \"codigo_registro\": \"$CODIGO\",
  \"descripcion\": \"Deseo retirar mi consentimiento y salir del registro de donadores.\"
}")
echo "$RESP" | json "
d=json.load(sys.stdin)['data']
print('  folio:', d['folio'])
print('  plazo:', d['plazo_dias_habiles'], 'días hábiles → responder antes del', d['fecha_limite_respuesta'])
print('  plazo confirmado por jurídico:', d['plazo_confirmado'])"
FOLIO=$(echo "$RESP" | json "print(json.load(sys.stdin)['data']['folio'])")

say "4. Recibir NO es resolver: el donador sigue disponible"
sqlq "SELECT estatus, ciclo_dato FROM rv_donador WHERE id=32;"

say "5. Consulta pública por folio (lo único que se le pide al titular)"
curl -s "$API/arco/solicitud/$FOLIO" | json "
d=json.load(sys.stdin)['data']
print('  estatus:', d['estatus'], '| semáforo:', d['semaforo'], '| vence:', d['fecha_limite_respuesta'])
print('  campos devueltos:', sorted(d.keys()))"

say "6. Un folio inventado → 404 (y no revela si existe algún otro)"
curl -s "$API/arco/solicitud/ARCO-2026-ZZZZZZZZ" | json "
d=json.load(sys.stdin);print(' ', d['status'],'|',d['message'])"

say "7. La bandeja exige arco:read — el clínico no la tiene"
printf "  clinico.prueba  → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/arco" -H "Authorization: Bearer $CLINICO")"
PRIVACIDAD=$(token_de privacidad.prueba)
printf "  privacidad.prueba → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/arco" -H "Authorization: Bearer $PRIVACIDAD")"

say "8. Bandeja del oficial de privacidad, ordenada por urgencia"
curl -s "$API/arco?abiertas=true" -H "Authorization: Bearer $PRIVACIDAD" | json "
d=json.load(sys.stdin)['data']
for s in d['solicitudes'][:5]:
    print('  ', s['folio'], s['tipo'].ljust(14), s['estatus'].ljust(12),
          'vence', s['fecha_limite_respuesta'], '[', s['semaforo'], ']',
          'vinculada' if s['vinculada'] else 'SIN VINCULAR')
print('  total abiertas:', d['total'])"
ID=$(curl -s "$API/arco?abiertas=true" -H "Authorization: Bearer $PRIVACIDAD" \
  | json "print([s['id'] for s in json.load(sys.stdin)['data']['solicitudes'] if s['folio']=='$FOLIO'][0])")

say "9. Semáforo del tablero"
curl -s "$API/arco/resumen" -H "Authorization: Bearer $PRIVACIDAD" | json "
d=json.load(sys.stdin)['data']
print('  abiertas:',d['abiertas'],'| verde:',d['verde'],'| ámbar:',d['ambar'],'| rojo:',d['rojo'])
print('  requiere atención:', d['requiere_atencion'])"

say "10. Cerrar sin redactar respuesta → se rechaza"
curl -s -X PATCH "$API/arco/$ID" -H "Authorization: Bearer $PRIVACIDAD" \
  -H 'Content-Type: application/json' -d '{"estatus":"atendida"}' \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

say "11. Se procesa la revocación (exige arco:resolve)"
curl -s -X POST "$API/arco/$ID/revocar" -H "Authorization: Bearer $PRIVACIDAD" \
  -H 'Content-Type: application/json' \
  -d '{"alcance":"total","motivo":"Solicitud del titular por escrito."}' \
  | json "
d=json.load(sys.stdin)['data']
print('  código:', d['codigo_registro'])
print('  estatus:', d['estatus'], '| ciclo del dato:', d['ciclo_dato'])
print('  perfiles HLA retirados de búsqueda:', d['perfiles_hla_retirados'])"

say "12. DESPUÉS · la misma búsqueda, ejecutada de nuevo"
curl -s -X POST "$API/compatibilidad/buscar" -H "Authorization: Bearer $CLINICO" \
  -H 'Content-Type: application/json' -d "$BUSCAR" \
  | json "
d=json.load(sys.stdin)['data']
for r in d['resultados']:
    print('  ', r['codigo_registro'], '->', r['grado'])
print('  total:', len(d['resultados']))
print('  ¿sigue apareciendo $CODIGO?:',
      'SÍ — FALLA' if any(r['codigo_registro']=='$CODIGO' for r in d['resultados']) else 'NO — correcto')"

say "13. La cascada quedó aplicada en la base"
sqlq "SELECT d.estatus, d.ciclo_dato, SUM(CASE WHEN h.disponible = 1 THEN 1 ELSE 0 END) AS hla_disponibles
                      FROM rv_donador d LEFT JOIN rv_donador_hla h ON h.codigo_registro=d.codigo_registro
                     WHERE d.id=32 GROUP BY d.estatus, d.ciclo_dato;"

say "14. El evento quedó auditado"
sqlq "SELECT TOP 3 usuario_nombre, accion, entidad_id, datos_despues AS detalle
                      FROM rv_auditoria
                     WHERE accion IN ('arco_solicitud_recibida','consentimiento_revocado')
                     ORDER BY id DESC;"

say "15. Revocar dos veces la misma solicitud no duplica el efecto"
curl -s -X POST "$API/arco/$ID/revocar" -H "Authorization: Bearer $PRIVACIDAD" \
  -H 'Content-Type: application/json' -d '{"alcance":"total"}' \
  | json "d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'][:70])"

echo
