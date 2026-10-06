#!/bin/bash
# Auditoría completa y visor (RV-8.5)
API="http://localhost:3000/v1"
PASS="RedVida.Pruebas.2026!"

say() { echo; echo "───── $1"; }
json() { python3 -c "import sys,json;$1" 2>/dev/null; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

ADMIN=$(token_de admin)
CLINICO=$(token_de clinico.prueba)

say "1. Una CONSULTA al padrón deja rastro (no solo las modificaciones)"
ANTES=$(sqlq -t "SELECT count(*) FROM rv_auditoria WHERE accion='consulta';")
curl -s -o /dev/null "$API/admin/donadores?limite=3" -H "Authorization: Bearer $CLINICO"
sleep 1
DESPUES=$(sqlq -t "SELECT count(*) FROM rv_auditoria WHERE accion='consulta';")
echo "  eventos 'consulta': $ANTES → $DESPUES"
sqlq "SELECT TOP 1 usuario_nombre, entidad, ruta, datos_despues AS detalle
                      FROM rv_auditoria WHERE accion='consulta' ORDER BY id DESC;"

say "2. Las rutas SIN datos personales no ensucian la bitácora"
CAT_ANTES=$(sqlq -t "SELECT count(*) FROM rv_auditoria;")
for r in "/health" "/catalogos/sexo" "/contenido/inicio"; do curl -s -o /dev/null "$API$r"; done
sleep 1
CAT_DESPUES=$(sqlq -t "SELECT count(*) FROM rv_auditoria;")
echo "  total tras 3 peticiones a catálogos/health/contenido: $CAT_ANTES → $CAT_DESPUES"
echo "  → sin variación: auditar todo enterraría lo que importa"

say "3. El visor exige 'admin:audit', que no tiene quien opera el padrón"
printf "  clinico.prueba (donador:read, hla:read) → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/admin/auditoria" -H "Authorization: Bearer $CLINICO")"
printf "  admin                                    → %s\n" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/admin/auditoria" -H "Authorization: Bearer $ADMIN")"

say "4. Filtros del visor"
curl -s "$API/admin/auditoria?accion=consulta&por_pagina=3" -H "Authorization: Bearer $ADMIN" | json "
d=json.load(sys.stdin)['data']
print('  total con accion=consulta:', d['total'], '| páginas:', d['total_paginas'])
for e in d['eventos']:
    print('   ', e['createdAt'][:19], (e['usuario_nombre'] or 'sin sesión')[:28].ljust(28), e['entidad'])"

say "5. Facetas: los desplegables salen de los datos reales"
curl -s "$API/admin/auditoria/facetas" -H "Authorization: Bearer $ADMIN" | json "
d=json.load(sys.stdin)['data']
print('  acciones:', ', '.join(f\"{a['accion']}({a['total']})\" for a in d['acciones']))
print('  entidades:', ', '.join(d['entidades']))
print('  usuarios:', len(d['usuarios']))"

say "6. Exportación a CSV"
curl -s -D /tmp/rv-cab.txt "$API/admin/auditoria/exportar?accion=consulta" \
  -H "Authorization: Bearer $ADMIN" -o /tmp/rv-audit.csv
grep -iE "content-type|content-disposition" /tmp/rv-cab.txt | sed 's/^/  /'
echo "  filas (con encabezado): $(wc -l < /tmp/rv-audit.csv | tr -d ' ')"
echo "  primera columna del encabezado lleva BOM para que Excel respete los acentos"

say "7. La descarga de la bitácora también se audita"
sqlq "SELECT TOP 1 usuario_nombre, accion, datos_despues AS detalle
                      FROM rv_auditoria WHERE accion='auditoria_exportada' ORDER BY id DESC;"

say "8. La bitácora no se puede alterar ni borrar, ni siquiera por SQL directo"
echo "  UPDATE:"
sqlq "UPDATE rv_auditoria SET accion='alterado' WHERE id=(SELECT MIN(id) FROM rv_auditoria);" 2>&1 | head -1 | sed 's/^/    /'
echo "  DELETE:"
sqlq "DELETE FROM rv_auditoria WHERE id=(SELECT MIN(id) FROM rv_auditoria);" 2>&1 | head -1 | sed 's/^/    /'
echo "  → rechazado por el trigger de inmutabilidad, que además deshace la transacción"

say "9. Triggers que protegen las tablas de evidencia"
sqlq "SELECT OBJECT_NAME(parent_id) AS tabla, name AS disparador
        FROM sys.triggers
       WHERE name IN ('tg_rv_auditoria_inmutable','tg_rv_consentimiento_inmutable','tg_rv_revelacion_inmutable');"

rm -f /tmp/rv-cab.txt /tmp/rv-audit.csv
echo
