# Manual de instalación y despliegue

**RedVidaMX** · Registro Público de Donadores Voluntarios de Células Madre
Hematopoyéticas · Folio estatal 12207

---

## 1. Requisitos

| Componente | Versión | Nota |
|---|---|---|
| Node.js | **24 LTS** (`>=24 <25`) | Declarado en `package.json`. Versiones anteriores no arrancan |
| pnpm | 10+ | `corepack enable` lo instala sin nada global |
| SQL Server | **2012+** | Base `Hcg_Cgi` (la misma que SIGMA). Índices filtrados y triggers; sin JSON nativo |
| Nginx | 1.24+ | Solo en producción |
| PM2 | 5+ | Solo en producción |

En producción hacen falta además: un dominio con DNS apuntando al servidor, un
certificado TLS y un servidor SMTP para el correo transaccional.

## 2. Estructura

```
redvida/
├── redvida-server/     API (Express 5 + Sequelize + TypeScript)
├── redvida-webapp/     SPA (React 19 + Vite + TanStack Router)
├── sql/                DDL de PostgreSQL, obsoleto (solo referencia histórica)
└── deploy/             Nginx, PM2, respaldos, endurecimiento
```

## 3. Base de datos

Las migraciones de `redvida-server/migrations/` se aplican **en orden numérico** con el
ejecutor incluido, que lleva la cuenta en `dbo.rv_schema_migrations` y corre cada
archivo en una sola transacción:

```bash
cd redvida-server
pnpm db:dry-run    # valida el DDL completo y lo deshace
pnpm db:migrate    # aplica lo pendiente
pnpm verify:models && pnpm verify:db
```

> El DDL de PostgreSQL de `sql/` quedó **obsoleto** y se conserva solo como referencia histórica.

Qué hace cada migración (detalle en [`migrations/README.md`](../migrations/README.md)):

| Archivo | Contenido |
|---|---|
| `001` | Catálogos |
| `002` | Seguridad: usuarios, roles, permisos |
| `003`–`005` | Donadores (con cifrado en reposo), HLA, muestras, compatibilidad |
| `006` | Cumplimiento: ARCO, revocación, retención, vulneraciones, auditoría |
| `007` | CMS |
| `008` | Configuración de cumplimiento e identificadores externos |
| `009` | Triggers: `updatedAt`, inmutabilidad, cascada de revocación, sincronización |
| `010` | Vistas |
| `011` | Datos semilla: catálogos, roles, permisos, contenido inicial |

Resultado: **42 tablas `rv_*`** (más `rv_schema_migrations`, de control).

## 4. Variables de entorno

Copiar `.env.example` a `.env` y completar. Las críticas:

| Variable | Qué es | Si falta |
|---|---|---|
| `DB_*` | Conexión a SQL Server (host, usuario, contraseña) | No arranca |
| `JWT_SECRET` | Firma de los tokens | En producción, no arranca |
| `DATA_ENCRYPTION_KEYS` | **Cifrado de datos sensibles** | En producción, no arranca |
| `DATA_INDEX_KEY` | Índice ciego para buscar por CURP | En producción, no arranca |
| `CORS_WHITELIST` | Orígenes permitidos | En producción, no arranca |
| `MAIL_HOST` | SMTP | En producción, no arranca |

`assertProductionSecrets()` comprueba las cinco últimas al arrancar con
`NODE_ENV=production` y aborta si falta alguna. Es deliberado: un registro
operando sin cifrado no da síntomas hasta que alguien accede a la base.

### Generar las llaves de cifrado

```bash
cd redvida-server
pnpm cifrado:llave    # ejecutar dos veces
```

```
DATA_ENCRYPTION_KEYS=v1:<primera llave>
DATA_INDEX_KEY=<segunda llave>
```

> **Perder `DATA_ENCRYPTION_KEYS` es perder los datos.** No hay recuperación.
> Custodiarla fuera del servidor y fuera del repositorio, con al menos una copia
> en un lugar distinto.
>
> Son dos llaves distintas a propósito: la primera cifra —no determinista—, la
> segunda alimenta un HMAC determinista que permite buscar. Reutilizar una sola
> anula la separación.

## 5. Instalación

```bash
cd redvida-server && pnpm install && pnpm build
cd ../redvida-webapp && pnpm install && pnpm build
```

El frontend necesita saber dónde vive la API en tiempo de compilación:

```bash
# redvida-webapp/.env.production
VITE_API_URL=https://redvidamx.mx/v1
```

## 6. Puesta en marcha

### Desarrollo

```bash
cd redvida-server && pnpm dev      # :3000
cd redvida-webapp && pnpm dev      # :5173
```

### Producción

```bash
cd redvida-server
pm2 start ecosystem.config.cjs --env production
pm2 save && pm2 startup
```

El frontend se sirve como estáticos desde `/var/www/redvidamx`. Nginx y el
endurecimiento del servidor están en [`deploy/`](../../deploy/README.md).

## 7. Migración de datos existentes al cifrado

Solo si ya hay donadores en claro (instalación previa al Sprint 8):

```bash
pnpm cifrado:migrar             # simulación: no escribe nada
pnpm cifrado:migrar --aplicar
```

La simulación cifra cada valor y lo descifra de vuelta para comprobar que
reproduce el original. Revisar su salida antes de aplicar.

Al terminar, `vw_rv_cifrado_estado` debe reportar 0 en todas las columnas
`*_en_claro`. Entonces —y solo entonces— se pueden eliminar las columnas en claro de `rv_donador`
(`curp`, `email`, `telefono`, `celular`, `direccion`) con una migración nueva; hoy quedan vacías.

## 8. Actualización

```bash
git pull
cd redvida-server && pnpm install && pnpm build
pnpm db:migrate                    # aplica las migraciones nuevas, si las hay
pm2 reload redvida-api                  # recarga sin cortar peticiones

cd ../redvida-webapp && pnpm install && pnpm build
rsync -a --delete dist/ /var/www/redvidamx/
```

`pm2 reload` reinicia las instancias de una en una: no hay ventana de caída.

**Antes de actualizar en producción**, hacer un respaldo:
`deploy/backup/respaldo.sh`.

## 9. Verificación

```bash
curl -s https://redvidamx.mx/v1/health | jq
```

```json
{ "data": { "status": "ok", "db": "connected", "env": "production" } }
```

La verificación completa del despliegue está en [`despliegue.md`](despliegue.md).

## 10. Problemas frecuentes

| Síntoma | Causa habitual |
|---|---|
| Arranca pero `db: disconnected` | Credenciales, o no hay ruta al SQL Server (`DB_HOST`/`DB_PORT`, firewall) |
| `No hay llave para la versión v1` | Se rotó `DATA_ENCRYPTION_KEYS` sin conservar la anterior |
| Los cambios no surten efecto en desarrollo | Ver la nota sobre `module-alias` en `src/server.ts` |
| 401 en todo el panel | El frontend se compiló con un `VITE_API_URL` equivocado |
| Timeouts intermitentes bajo carga | Pool de conexiones agotado: instancias PM2 × pool > `max_connections` |
