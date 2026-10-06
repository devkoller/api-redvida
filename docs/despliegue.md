# Despliegue y verificación · RV-9.5

Procedimiento para poner el sistema en producción y comprobar que quedó bien.

> **No se ha ejecutado.** No hay servidor provisionado. Este documento está
> escrito para seguirse paso a paso el día que lo haya, y cada bloque marcado
> con ☐ debe quedar comprobado antes de dar el despliegue por bueno.

---

## Antes de empezar

| ☐ | Requisito | Quién lo resuelve |
|---|---|---|
| ☐ | Servidor provisionado y endurecido | Infraestructura · [`deploy/endurecimiento.md`](../../deploy/endurecimiento.md) |
| ☐ | Dominio con DNS apuntando al servidor | Institución |
| ☐ | Certificado TLS emitido | certbot |
| ☐ | Credenciales SMTP | Institución |
| ☐ | Llaves de cifrado generadas y **custodiadas fuera del servidor** | Responsable técnico |
| ☐ | Credenciales de SQL Server para la API (host de **producción** `10.2.1.9`) | Responsable técnico |
| ☐ | **Textos legales definitivos** (consentimiento y aviso) | Área jurídica |
| ☐ | Responsable del tratamiento definido (B-1) | Institución |

Los dos últimos son bloqueantes reales: **el registro no puede abrirse al
público con los textos marcados como provisionales.**

---

## 1. Base de datos

La base es la rectora de SIGMA (`Hcg_Cgi`) en SQL Server; no se crea. Las tablas
de RedVida (`rv_*`) se agregan con las migraciones. **Confirmar que `.env` apunta
al host de producción (`10.2.1.9`) y no al de desarrollo (`10.2.1.99`).**

```bash
cd /opt/redvida/redvida-server
pnpm db:status      # qué falta
pnpm db:dry-run     # valida el DDL y lo deshace
pnpm db:migrate     # aplica
pnpm verify:models
```

☐ `SELECT COUNT(*) FROM sys.tables WHERE name LIKE 'rv[_]%' AND name <> 'rv_schema_migrations'` → **42**

## 2. Variables de entorno

```bash
cd /opt/redvida/redvida-server
cp .env.example .env
chmod 600 .env && chown redvida:redvida .env
```

Completar. Generar las llaves:

```bash
pnpm cifrado:llave    # dos veces
```

☐ `NODE_ENV=production` · ☐ `JWT_SECRET` propio · ☐ `DATA_ENCRYPTION_KEYS` ·
☐ `DATA_INDEX_KEY` · ☐ `CORS_WHITELIST` con el dominio real · ☐ `MAIL_HOST`

> Si falta alguna de las cinco últimas, el servidor **no arranca**. Es
> deliberado.

## 3. Compilar y arrancar

```bash
pnpm install --frozen-lockfile && pnpm build
pm2 start ecosystem.config.cjs --env production
pm2 save && pm2 startup
```

☐ `pm2 list` → 4 instancias `online`

## 4. Frontend

```bash
cd /opt/redvida/redvida-webapp
echo "VITE_API_URL=https://redvidamx.mx/v1" > .env.production
pnpm install --frozen-lockfile && pnpm build
rsync -a --delete dist/ /var/www/redvidamx/
```

☐ `/var/www/redvidamx/index.html` existe · ☐ **`axe.min.js` NO está en `dist/`**

## 5. Nginx y TLS

```bash
certbot certonly --webroot -w /var/www/certbot -d redvidamx.mx -d www.redvidamx.mx
cp deploy/nginx/redvidamx.conf /etc/nginx/sites-available/redvidamx
cp deploy/nginx/snippets/redvida-proxy.conf /etc/nginx/snippets/
ln -s /etc/nginx/sites-available/redvidamx /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

Sustituir `redvidamx.mx` por el dominio real en el archivo antes de aplicarlo.

☐ `nginx -t` sin errores · ☐ renovación automática: `systemctl list-timers | grep certbot`

## 6. Respaldos y rotación

```bash
cp deploy/logrotate/redvida /etc/logrotate.d/redvida
logrotate -d /etc/logrotate.d/redvida        # simulación
crontab -e   # 15 2 * * * /opt/redvida/deploy/backup/respaldo.sh >> /var/log/redvida/respaldo.log 2>&1
```

☐ Ejecutar el respaldo **una vez a mano** y comprobar que la verificación de
verificación pasa · ☐ `RV_BACKUP_SQL_DIR` y su montaje en `RV_BACKUP_DIR` · ☐ `RV_BACKUP_GPG` definido · ☐ `RV_BACKUP_REMOTO` definido

## 7. Alta del administrador institucional

`pnpm seed:usuarios` **no se usa en producción** —crea cuentas con contraseña
conocida y se niega a correr con `NODE_ENV=production`—.

```sql
INSERT INTO rv_usuario (usuario, nombre, email, password_hash, activo, debe_cambiar_password)
VALUES ('<usuario>', '<nombre>', '<correo>', '<hash bcrypt coste 12>', TRUE, TRUE);

INSERT INTO rv_usuario_rol (usuario_id, rol_id)
SELECT u.id, r.id FROM rv_usuario u, rv_rol r
 WHERE u.usuario = '<usuario>' AND r.clave = 'admin';
```

```bash
node -e "console.log(require('bcryptjs').hashSync('<contraseña>', 12))"
```

☐ `debe_cambiar_password = TRUE` · ☐ Credenciales entregadas **por canal
seguro**, nunca por correo · ☐ La persona configuró su segundo factor en el
primer acceso (el rol `admin` lo exige)

---

## 8. Verificación

### Humo — el recorrido completo

```bash
curl -s https://redvidamx.mx/v1/health | jq
```

☐ `status: ok` · ☐ `db: connected` · ☐ `env: production`

☐ La landing carga y su contenido viene del CMS
☐ Un registro completo: alta → OTP por correo real → elegibilidad → consentimiento → constancia en PDF
☐ El correo del OTP **llega** (aquí es donde se descubre que el SMTP está mal)
☐ Login en el panel → segundo factor → tablero con datos
☐ Carga de un lote HLA pequeño
☐ Una búsqueda de compatibilidad devuelve códigos, no identidades
☐ Una solicitud ARCO desde el formulario público genera folio y llega el correo

### Seguridad

```bash
curl -sI https://redvidamx.mx | grep -iE 'strict-transport|content-security|x-frame'
curl -sI http://redvidamx.mx | grep -i location          # debe redirigir a https
curl -s -o /dev/null -w '%{http_code}\n' https://redvidamx.mx/v1/admin/donadores   # 401
```

☐ HSTS presente · ☐ HTTP redirige · ☐ Rutas admin devuelven 401 sin sesión
☐ **SSL Labs: A o superior** → <https://www.ssllabs.com/ssltest/>
☐ El puerto 1433 de SQL Server solo es alcanzable desde el servidor de la API (regla de firewall en el host SQL)

### Datos

```sql
SELECT * FROM vw_rv_cifrado_estado;
SELECT OBJECT_NAME(parent_id) AS tabla, name
  FROM sys.triggers
 WHERE name IN ('tg_rv_auditoria_inmutable', 'tg_rv_consentimiento_inmutable', 'tg_rv_revelacion_inmutable');
```

☐ Todas las columnas `*_en_claro` en **0**
☐ Las 3 tablas inmutables tienen su trigger (`pnpm verify:db` prueba que rechazan UPDATE/DELETE)

### Rendimiento

```bash
CARGA_API=https://redvidamx.mx/v1 pnpm carga padron
```

☐ p95 < 800 ms · ☐ Sin 5xx

> No ejecutar el escenario de registro contra producción: crea donadores reales.

---

## 9. Después del despliegue

☐ Sonda externa apuntando a `/v1/health`, cada minuto
☐ Alerta de vencimiento del certificado, 21 días antes
☐ Alerta de disco al 80%
☐ La salida del respaldo nocturno llega a alguien que la lea
☐ Primer respaldo verificado
☐ `BLOQUEANTES.md` actualizado con lo que se haya resuelto

---

## Vuelta atrás

Si algo sale mal después de una actualización:

```bash
cd /opt/redvida && git checkout <etiqueta-anterior>
cd redvida-server && pnpm install --frozen-lockfile && pnpm build
pm2 reload redvida-api

cd ../redvida-webapp && pnpm build && rsync -a --delete dist/ /var/www/redvidamx/
```

**Los cambios de esquema no se revierten solos.** Las migraciones solo avanzan:
si la actualización incluyó migraciones nuevas, la vuelta atrás es **restaurar el
respaldo previo** de la base (`RESTORE DATABASE` a cargo de quien administra la
instancia, con el archivo `.bak` que genera `deploy/backup/respaldo.sh`) o
escribir una migración que corrija.

Por eso el respaldo antes de actualizar no es opcional.
