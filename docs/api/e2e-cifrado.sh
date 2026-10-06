#!/bin/bash
# Cifrado en reposo de datos sensibles (RV-8.4)
API="http://localhost:3000/v1"

say() { echo; echo "───── $1"; }
json() { python3 -c "import sys,json;$1" 2>/dev/null; }

source "$(dirname "$0")/_sesion.sh"
ADMIN=$(token_de admin)

say "1. Estado del padrón: nada debe quedar en claro"
sqlq "SELECT * FROM vw_rv_cifrado_estado;"

say "2. Así se ve el dato en la base"
sqlq -x "SELECT TOP 1 codigo_registro,
                              LEFT(curp_cifrado, 46) + N'…' AS curp_cifrado,
                              LEFT(curp_indice, 24) + N'…' AS curp_indice,
                              curp AS curp_en_claro
                         FROM rv_donador WHERE deletedAt IS NULL;"

say "3. El MISMO CURP produce textos cifrados DISTINTOS"
node -e "
require('dotenv').config()
const { createCipheriv, randomBytes } = require('crypto')
const llave = Buffer.from(process.env.DATA_ENCRYPTION_KEYS.split(':')[1], 'base64')
const cifrar = (v) => {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', llave, iv)
  return 'v1:' + iv.toString('base64') + ':' +
         Buffer.concat([c.update(v,'utf8'), c.final()]).toString('base64').slice(0,20) + '…'
}
const curp = 'MELM830514HJCNPR04'
for (let i=0;i<3;i++) console.log('  ', cifrar(curp))
console.log('  → nadie puede deducir de la base que dos donadores comparten un dato')
"

say "4. …pero el índice ciego SÍ es estable (por eso permite buscar)"
node -e "
require('dotenv').config()
const { createHmac } = require('crypto')
const h = (v) => createHmac('sha256', process.env.DATA_INDEX_KEY).update(v).digest('hex')
for (let i=0;i<2;i++) console.log('  ', h('MELM830514HJCNPR04').slice(0,48) + '…')
console.log('  → determinista, y por eso lleva llave propia: sin ella el hash no se recalcula')
"

say "5. La API descifra para quien tiene permiso"
CODIGO=$(sqlq -t "SELECT TOP 1 codigo_registro FROM rv_donador WHERE deletedAt IS NULL AND curp_cifrado IS NOT NULL;")
curl -s "$API/admin/donadores/$CODIGO" -H "Authorization: Bearer $ADMIN" | json "
d=json.load(sys.stdin)['data']['donador']
print('  código:', d['codigo_registro'])
print('  curp:  ', d.get('curp'))
print('  email: ', d.get('email'))"

say "6. …y NUNCA expone las columnas internas"
curl -s "$API/admin/donadores/$CODIGO" -H "Authorization: Bearer $ADMIN" | json "
d=json.load(sys.stdin)['data']['donador']
fugas=[k for k in d if k.endswith(('_cifrado','_cifrada','_indice','_hash'))]
print('  columnas internas en la respuesta:', fugas or 'ninguna — correcto')
print('  → curp_indice y email_hash identifican de forma estable a una persona')
print('    sin necesidad de llave: exponerlos permitiría correlacionarla')"

say "7. Buscar por CURP sigue funcionando (vía índice ciego)"
CURP=$(curl -s "$API/admin/donadores/$CODIGO" -H "Authorization: Bearer $ADMIN" | json "print(json.load(sys.stdin)['data']['donador']['curp'])")
curl -s "$API/admin/donadores?busqueda=$CURP" -H "Authorization: Bearer $ADMIN" | json "
d=json.load(sys.stdin)['data']
print('  buscando «$CURP» →', len(d), 'resultado(s)')
for x in d: print('   ', x['codigo_registro'], x['nombre'], x['apellido_pat'])"

say "8. La unicidad de CURP se mantiene sobre el índice, no sobre el texto"
sqlq "SELECT name AS indice, is_unique, filter_definition
                      FROM sys.indexes
                     WHERE object_id = OBJECT_ID('dbo.rv_donador') AND name LIKE '%curp%';"

say "9. Un texto cifrado alterado NO se descifra en silencio"
node -e "
require('dotenv').config()
const { createCipheriv, createDecipheriv, randomBytes } = require('crypto')
const llave = Buffer.from(process.env.DATA_ENCRYPTION_KEYS.split(':')[1], 'base64')
const iv = randomBytes(12)
const c = createCipheriv('aes-256-gcm', llave, iv)
const datos = Buffer.concat([c.update('MELM830514HJCNPR04','utf8'), c.final()])
const tag = c.getAuthTag()

// Se altera un byte del texto cifrado, como haría quien manipulara la base.
const alterado = Buffer.from(datos); alterado[0] ^= 1
const d = createDecipheriv('aes-256-gcm', llave, iv)
d.setAuthTag(tag)
try { d.update(alterado); d.final(); console.log('  se descifró — FALLA') }
catch { console.log('  rechazado: GCM detecta la manipulación por el tag de autenticación') }
"

say "10. La rotación de llaves está prevista"
sqlq -t "SELECT DISTINCT LEFT(curp_cifrado, CHARINDEX(':', curp_cifrado) - 1) FROM rv_donador WHERE curp_cifrado IS NOT NULL;" | sed 's/^/  versión en uso: /'
echo "  → cada valor lleva su versión. Rotar es añadir la llave nueva delante en"
echo "    DATA_ENCRYPTION_KEYS y recifrar en segundo plano, sin parar el servicio."

say "11. La migración quedó auditada"
sqlq "SELECT TOP 1 accion, datos_despues FROM rv_auditoria
                     WHERE accion='cifrado_migrado' ORDER BY id DESC;"

echo
