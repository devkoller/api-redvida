#!/bin/bash
# CMS autoadministrable (Sprint 7)
API="http://localhost:3000/v1"
TMP=$(mktemp -d)

say() { echo; echo "───── $1"; }

# El MFA es obligatorio para `admin` y `validador_clinico` (RV-8.3), así que el
# token se obtiene con el helper compartido, que atraviesa el segundo factor.
source "$(dirname "$0")/_sesion.sh"

PAGINA=$(curl -s "$API/cms/paginas" | python3 -c "
import sys,json
for p in json.load(sys.stdin)['data']:
    if p['slug']=='inicio': print(p['id'])")
echo "página 'inicio' = id $PAGINA"

say "1. Contenido público (lo único que consume el sitio)"
curl -s "$API/contenido/inicio" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('version:',d['version'],'| bloques:',len(d['bloques']))
for b in d['bloques']: print('  ',b['tipo'])"

say "2. ETag: la segunda petición no transfiere nada"
ETAG=$(curl -s -D - -o /dev/null "$API/contenido/inicio" | grep -i '^etag:' | tr -d '\r' | cut -d' ' -f2)
echo "ETag: $ETAG"
curl -s -o /dev/null -w "con If-None-Match → HTTP %{http_code}\n" -H "If-None-Match: $ETAG" "$API/contenido/inicio"

say "3. Editar un bloque NO cambia el sitio público hasta publicar"
BLOQUE=$(curl -s "$API/cms/paginas/$PAGINA/bloques" | python3 -c "
import sys,json
for b in json.load(sys.stdin)['data']['bloques']:
    if b['tipo']=='hero': print(b['id']); break")
curl -s -X PATCH "$API/cms/bloques/$BLOQUE" -H 'Content-Type: application/json' -d '{
  "contenido":{"titulo":"TÍTULO EDITADO SIN PUBLICAR","subtitulo":"<p>Prueba</p>","cta_texto":"Registrarme","cta_url":"/registro","nota":"nota"}}' \
  | python3 -c "import sys,json;print('  borrador actualizado:',json.load(sys.stdin)['data']['contenido']['titulo'])"
curl -s "$API/contenido/inicio" | python3 -c "
import sys,json
print('  el sitio público sigue diciendo:',json.load(sys.stdin)['data']['bloques'][0]['contenido']['titulo'])"

say "4. Publicar → ahora sí cambia"
curl -s -X POST "$API/cms/paginas/$PAGINA/publicar" -H 'Content-Type: application/json' \
  -d '{"comentario":"Prueba de publicación"}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('  versión',d['numero_version'],'con',d['bloques_publicados'],'bloques')"
curl -s "$API/contenido/inicio" | python3 -c "
import sys,json
print('  el sitio público ahora dice:',json.load(sys.stdin)['data']['bloques'][0]['contenido']['titulo'])"

say "5. XSS: intentar guardar <script> y onerror= en un bloque de texto"
curl -s -X POST "$API/cms/paginas/$PAGINA/bloques" -H 'Content-Type: application/json' -d '{
  "tipo":"texto",
  "contenido":{"titulo":"<script>alert(1)</script>Título","contenido":"<p>Hola</p><script>alert(2)</script><img src=x onerror=alert(3)><a href=\"javascript:alert(4)\">clic</a>"}}' \
  | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('  titulo guardado:  ',repr(d['contenido']['titulo']))
print('  contenido guardado:',repr(d['contenido']['contenido']))"
echo "  --- verificación directa en la base de datos ---"
sqlq -t "SELECT TOP 1 contenido FROM rv_cms_bloque WHERE pagina_id=$PAGINA ORDER BY id DESC;" | head -c 300
echo

say "6. Bloque con contenido inválido → 400, no se guarda"
curl -s -X POST "$API/cms/paginas/$PAGINA/bloques" -H 'Content-Type: application/json' \
  -d '{"tipo":"estadisticas","contenido":{"cifras":[]}}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'],'|',d.get('cause'))"

say "7. Historial de versiones"
curl -s "$API/cms/paginas/$PAGINA/versiones" | python3 -c "
import sys,json
for v in json.load(sys.stdin)['data']:
    print(f\"  v{v['numero_version']}{' (vigente)' if v['es_vigente'] else ''} — {v['comentario'] or 'sin comentario'}\")"

say "8. Revertir a la versión 1 restaura el contenido exacto"
curl -s -X POST "$API/cms/paginas/$PAGINA/revertir/$(curl -s "$API/cms/paginas/$PAGINA/versiones" | python3 -c "
import sys,json
for v in json.load(sys.stdin)['data']:
    if v['numero_version']==1: print(v['id'])")" \
  -H 'Content-Type: application/json' \
  | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print('  nueva versión',d['numero_version'],'revertida desde la',d['revertido_desde'])"
curl -s "$API/contenido/inicio" | python3 -c "
import sys,json
print('  el sitio dice ahora:',json.load(sys.stdin)['data']['bloques'][0]['contenido']['titulo'])"

say "9. Página no editable (aviso de privacidad) → 403"
AVISO=$(curl -s "$API/cms/paginas" | python3 -c "
import sys,json
for p in json.load(sys.stdin)['data']:
    if p['slug']=='aviso-privacidad': print(p['id'])")
curl -s -X POST "$API/cms/paginas/$AVISO/bloques" -H 'Content-Type: application/json' \
  -d '{"tipo":"texto","contenido":{"contenido":"<p>x</p>"}}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'][:80])"

say "10. Medios: un .php renombrado a .jpg es rechazado"
printf '<?php system($_GET["c"]); ?>' > "$TMP/malicioso.jpg"
curl -s -X POST "$API/cms/media" -F "archivo=@$TMP/malicioso.jpg" -F "texto_alt=Imagen de prueba" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'][:100])"

say "11. Imagen válida sin texto alternativo → 400"
python3 -c "
import zlib,struct
def chunk(t,d):
    c=t+d; return struct.pack('>I',len(d))+c+struct.pack('>I',zlib.crc32(c))
png=b'\x89PNG\r\n\x1a\n'
png+=chunk(b'IHDR',struct.pack('>IIBBBBB',4,4,8,2,0,0,0))
raw=b''.join(b'\x00'+b'\xff\x00\x00'*4 for _ in range(4))
png+=chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
open('$TMP/valida.png','wb').write(png)"
curl -s -X POST "$API/cms/media" -F "archivo=@$TMP/valida.png" -F "texto_alt=" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'][:110])"

say "12. Imagen válida con texto alternativo → 201 y derivados"
curl -s -X POST "$API/cms/media" -F "archivo=@$TMP/valida.png" -F "texto_alt=Cuadro rojo de prueba" \
  | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('  guardada:',d['nombre_archivo'],'|',d['mime_type'],'|',d['ancho'],'x',d['alto'])
print('  texto_alt:',d['texto_alt'])"

say "13. Subir la misma imagen otra vez → deduplicada, no se duplica en disco"
curl -s -X POST "$API/cms/media" -F "archivo=@$TMP/valida.png" -F "texto_alt=Otro texto" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'| duplicado:',d['data']['duplicado'])"

say "14. Slug inexistente → 404"
curl -s "$API/contenido/no-existe" | python3 -c "import sys,json;d=json.load(sys.stdin);print(' ',d['status'],'|',d['message'])"

rm -rf "$TMP"
echo
