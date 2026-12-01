# Migraciones — RedVidaMX (SQL Server)

T-SQL para **SQL Server 2012** (compatibilidad 2008 R2 en mente), base **`Hcg_Cgi`**, esquema `dbo`, prefijo `rv_`. Es la misma instancia y la misma base rectora que usa SIGMA; RedVida solo agrega sus tablas.

```bash
pnpm db:dry-run   # ejecuta todo y lo deshace
pnpm db:migrate   # aplica las pendientes (registro en dbo.rv_schema_migrations)
pnpm db:status
```

| Archivo | Contenido | Equivale en `sql/` (PostgreSQL) |
|---|---|---|
| `001_catalogos` | Catálogos, CLUES, loci y alelos HLA, motivos | `01` |
| `002_rbac` | Usuarios, sesiones, roles, permisos | `02` |
| `003_donadores` | Aviso de privacidad, donador (con cifrado, campos clínicos y disposición a donar), OTP, elegibilidad, consentimiento | `03` + `11`/`15`/`16`/`17` |
| `004_hla_muestras` | Lotes, muestras (NOM-253), perfil HLA | `04` |
| `005_compatibilidad` | Búsquedas, resultados, revelación | `05` + `14` |
| `006_cumplimiento` | ARCO, revocación, vulneraciones, retención, auditoría | `06` + `14` |
| `007_cms` | Páginas, versiones, bloques, medios, menús, configuración | `07` |
| `008_config_cumplimiento` | Configuración del régimen, registros externos, identificadores | `11` |
| `009_triggers` | `updatedAt`, inmutabilidad, cascada de revocación, vigencias | `08` |
| `010_vistas` | Permisos efectivos, estado del cifrado | `02` + `16` |
| `011_seeds` | Catálogos, roles, permisos, admin, políticas, CMS, cumplimiento | `10` + `11` + `12` |
| `012_permiso_cumplimiento_config` | Permiso `cumplimiento:config` (administrar bloqueantes B-1/B-2), otorgado a `admin` y `oficial_privacidad`. **Revertido en la 015**: no era lo que se necesitaba | — (nuevo tras la migración) |
| `013_cat_pregunta_elegibilidad` | Catálogo editable del cuestionario de elegibilidad (preguntas + reglas de descarte/diferimiento), sustituye a `elegibilidad.rules.ts` | — (nuevo tras la migración) |
| `014_permiso_elegibilidad_config` | Permiso `elegibilidad:config` (administrar el cuestionario de elegibilidad), otorgado solo a `admin` | — (nuevo tras la migración) |
| `015_quitar_permiso_cumplimiento_config` | Revierte la 012: quita `cumplimiento:config`. La pantalla que protegía no resultó ser lo que se necesitaba | — (nuevo tras la migración) |
| `024_sitio_constructor` | Constructor de páginas del sitio (portado de Micrositios SIGMA): `rv_sitio`, páginas en árbol (= menú), versiones de solo inserción, biblioteca con dedup, bitácora de publicación, redirecciones y las vistas públicas `rv_sitio_v_*`. Siembra el sitio `redvida`. Después: `pnpm sitio:migrar-cms` (simulacro) y `pnpm sitio:migrar-cms --aplicar` para pasar «Inicio» y «Preguntas» del CMS anterior | — (nuevo tras la migración) |
| `025_sitio_plantilla_pagina` | Columna `plantilla` en `rv_sitio_pagina` (`narrativa` = la landing con escena 3D, «Más información») y la vista `rv_sitio_v_pagina_publicada` con esa columna | — (nuevo tras la migración) |
| `026_sitio_noticias` | Noticias: plantilla `noticia` y, en cada versión, `firma`, `fecha_nota` e `imagen_archivo_id` (portada / imagen al compartir); la vista pública las expone | — (nuevo tras la migración) |
| `027_sitio_vistas` | Contador de vistas por página y día (`rv_sitio_vista`), para las noticias; sin datos de quien visita | — (nuevo tras la migración) |
| `028_sitio_publicaciones` | Publicaciones del equipo: catálogo `rv_sitio_articulo` (enlaces a artículos, capítulos, ponencias…) ligado a los perfiles con `rv_sitio_articulo_autor`; vistas públicas `rv_sitio_v_articulo*` | — (nuevo tras la migración) |

Es el **estado final** del esquema (los parches 11–17 ya están integrados).

## Cómo se tradujo PostgreSQL → SQL Server

| PostgreSQL | SQL Server | Consecuencia |
|---|---|---|
| `TIMESTAMPTZ` | `datetimeoffset(3)` | Es lo que Sequelize mapea a `DataTypes.DATE`; guarda el instante exacto. (Las tablas `Sigma_*` usan `datetime2` en UTC; aquí se evita la doble conversión de horario.) |
| `JSONB` | `nvarchar(max)` | Sin índice ni filtro por contenido (2012 no tiene JSON). Ver `columnaJson()` |
| `INET` | `varchar(45)` | |
| `SERIAL`/`BIGSERIAL` | `IDENTITY(1,1)` | |
| `VARCHAR`/`TEXT` | `nvarchar(n)`/`nvarchar(max)` | Unicode, como el resto de SIGMA |
| Índice único **parcial** | Índice único **filtrado** | Igual que en PG, salvo que SQL Server trata los `NULL` como iguales: `curp_indice` lleva `AND curp_indice IS NOT NULL` |
| `CHECK (x ~ 'regex')` | `LIKE` con `COLLATE Latin1_General_100_BIN2` | La collation del servidor es `Modern_Spanish_CI_AS` (insensible a mayúsculas): sin BIN2, `[A-Z]` aceptaría minúsculas y `email = lower(email)` siempre sería verdadero |
| Triggers `BEFORE` | Triggers `AFTER` por conjuntos | No existe `BEFORE`/`OLD`/`NEW`. Ver abajo |
| `fn_generar_codigo_registro()` | `DEFAULT` con `NEWID()` + `generarCodigoRegistro()` en Node | Una UDF escalar no puede usar funciones no deterministas |
| Trigram (`pg_trgm`) | Índice normal por apellidos | La búsqueda por nombre con `%x%` recorre el padrón |
| `unaccent` | — | Búsqueda con la collation de la columna (sensible a acentos) |

### Acciones referenciales

SQL Server rechaza `ON DELETE SET NULL/CASCADE` cuando hay **rutas de cascada múltiples o ciclos**, y en llaves autorreferenciadas. Por eso las `ON DELETE SET NULL` de PostgreSQL pasaron a `NO ACTION`, y `rv_usuario_sesion.reemplazada_por` quedó **sin FK** (puntero histórico). Se conservan los `CASCADE` sin ambigüedad (OTP, sesiones, elegibilidad, resultados de búsqueda, versiones y bloques del CMS, roles y permisos). No cambia el comportamiento real: todo el borrado de esta base es **lógico** (`deletedAt`).

### Triggers

- **`updatedAt`**: un trigger `AFTER UPDATE` por tabla, generado por la propia migración.
- **Tablas inmutables** (`rv_consentimiento`, `rv_auditoria`, `rv_revelacion`): `AFTER UPDATE, DELETE` que hace `ROLLBACK` y lanza el error. Sequelize avisa "no corresponding BEGIN TRANSACTION" al intentar deshacer una transacción que el trigger ya deshizo: es esperado.
- **Vigencia única** del aviso de privacidad y de la configuración de cumplimiento: sin `BEFORE`, el trigger `AFTER INSERT` cierra el anterior; ya no hay índice único parcial sobre "vigente".
- **Cascada de revocación** y **sincronización del HLA**: idénticas en efecto, ahora por conjuntos.
- Todos los modelos usan `hasTrigger: true` (ver `src/config/db/redvida.ts`).

## Para la siguiente migración

1. Archivo nuevo `012_descripcion.sql`; nunca editar uno ya aplicado.
2. Separar lotes con `GO`. Un `CREATE TRIGGER`/`CREATE VIEW` va solo en su lote; los `CREATE INDEX` filtrados, en un lote aparte del `CREATE TABLE`.
3. Sintaxis de 2012: sin `DROP ... IF EXISTS`, `CREATE OR ALTER`, `STRING_AGG`, `JSON_VALUE`, `TRIM`.
4. `pnpm db:dry-run`, luego `pnpm db:migrate`, luego `pnpm verify:models && pnpm verify:db`.
