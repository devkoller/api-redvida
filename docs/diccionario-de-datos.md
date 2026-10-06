# Diccionario de datos

**42 tablas** `rv_*` en SQL Server (base `Hcg_Cgi`). El esquema completo está en `migrations/`, en orden
numérico; este documento explica **por qué** está así.

---

## La decisión que gobierna todo el modelo

La identidad y la genética viven en tablas separadas y **no comparten llave
foránea con el dato personal**:

```
rv_donador                       rv_donador_hla
├── id                           ├── id
├── nombre, curp_cifrado…        ├── codigo_registro  ←── el único vínculo
└── codigo_registro ────────────→└── locus, alelos…
```

`codigo_registro` es opaco: `RVMX-` + 12 caracteres base32 generados por
`fn_generar_codigo_registro()`. No deriva de ningún dato de la persona, así que
conocerlo no revela nada sobre ella.

**Consecuencia práctica:** el motor de compatibilidad opera exclusivamente sobre
`rv_donador_hla`. Una búsqueda nunca toca datos personales, y quien tenga
permiso para buscar no obtiene identidades por el simple hecho de buscar. Para
levantar el seudónimo hace falta `donador:reveal`, un permiso aparte, y la
revelación queda registrada con nombre y justificación en `rv_revelacion`.

---

## Tablas por dominio

### Donadores

| Tabla | Filas por | Qué guarda |
|---|---|---|
| `rv_donador` | persona | Identidad, contacto, estatus, ciclo del dato. 43 columnas |
| `rv_donador_otp` | intento | Códigos de verificación de correo, hasheados |
| `rv_elegibilidad` | evaluación | **Histórico completo**: cada evaluación inserta una fila nueva |
| `rv_donador_identificador` | registro externo | Identificadores ante RNT, CENATRA, WMDA |

`rv_elegibilidad` no se actualiza nunca. La vigente es la de `createdAt` más
reciente. Sobrescribir haría imposible reconstruir por qué se difirió a alguien
en una fecha dada, que es justo lo que una consulta del titular pregunta.

**Columnas cifradas de `rv_donador`** (RV-8.4):

| Columna en claro | Reemplazo |
|---|---|
| `curp` | `curp_cifrado` (AES-256-GCM) + `curp_indice` (HMAC-SHA256, único) |
| `email` | `email_cifrado` + `email_hash` (SHA-256, único) |
| `telefono`, `celular` | `telefono_cifrado`, `celular_cifrado` |
| `direccion` | `direccion_cifrada` |

Las columnas en claro quedan vacías tras la migración y se eliminarán cuando la
operación se estabilice (ver `sql/16_cifrado_limpieza.sql`).

`curp_indice` es determinista para poder buscar y garantizar unicidad; por eso
usa una llave propia, distinta de la de cifrado. **Nunca sale de la API**: es un
identificador seudónimo estable y quien lo obtuviera podría correlacionar a una
persona entre respuestas sin necesitar ninguna llave.

### HLA y trazabilidad

| Tabla | Qué guarda |
|---|---|
| `rv_donador_hla` | Perfil genético. Una fila por locus |
| `rv_lote_tipificacion` | Lotes cargados desde el laboratorio |
| `rv_muestra` | Cadena de custodia (NOM-253) |
| `rv_cat_locus_hla`, `rv_alelo_referencia` | Catálogo IMGT/HLA |

`rv_donador_hla` guarda los alelos **descompuestos** (`alelo_1_grupo`,
`alelo_1_proteina`) para poder indexar y comparar, y además `alelo_1_raw` y
`gl_string` **íntegros**. Los primeros son para el motor; los segundos son la
verdad. Una ambigüedad genotípica que se pierda al normalizar no se puede
recuperar, y en este dominio eso significa un falso positivo clínico.

`disponible` es la bandera que el motor consulta. La mantienen los triggers: si
un donador se da de baja, se bloquea o se revoca su consentimiento, sus perfiles
pasan a `FALSE` automáticamente.

### Compatibilidad

| Tabla | Qué guarda |
|---|---|
| `rv_busqueda` | Cada búsqueda ejecutada, con el perfil del paciente |
| `rv_busqueda_resultado` | Candidatos devueltos y su puntaje |
| `rv_revelacion` | **Quién levantó qué seudónimo, cuándo y por qué** |

`rv_busqueda.usuario_id` admite NULL: la política de retención anonimiza las
búsquedas antiguas conservando el dato estadístico.

### Consentimiento y cumplimiento

| Tabla | Qué guarda |
|---|---|
| `rv_consentimiento` | Aceptación firmada, con hash del documento y del PDF |
| `rv_aviso_privacidad` | Versiones del aviso, con vigencia |
| `rv_solicitud_arco` | Solicitudes de derechos, con folio y plazo |
| `rv_revocacion_consentimiento` | Retiros del registro |
| `rv_retencion_politica` | Cuánto se conserva cada tipo de dato |
| `rv_retencion_ejecucion` | Corridas de la rutina, simuladas y reales |
| `rv_vulneracion` | Incidentes de seguridad |
| `rv_config_cumplimiento` | Régimen aplicable, responsable, plazos |

`rv_consentimiento` es **solo INSERT** para la aplicación: es evidencia legal.
Corregir un consentimiento no es editarlo, es firmar uno nuevo.

`rv_config_cumplimiento` es lo que permitió desbloquear B-1: el plazo ARCO, el
responsable y el régimen aplicable son filas, no constantes. Cambiarlos surte
efecto sin reiniciar.

### Seguridad

| Tabla | Qué guarda |
|---|---|
| `rv_usuario` | Personal del registro. Contraseña bcrypt, secreto MFA |
| `rv_rol`, `rv_permiso`, `rv_rol_permiso`, `rv_usuario_rol` | RBAC |
| `rv_usuario_sesion` | Refresh tokens, hasheados |
| `rv_auditoria` | **Bitácora inmutable** |

`vw_rv_permisos_efectivos` resuelve usuario → roles → permisos aplicando los
filtros de `activo` y borrado lógico en cada salto. Toda comprobación de permiso
pasa por ahí; replicar esa lógica con `include` de Sequelize la duplicaría.

### CMS

`rv_cms_pagina`, `rv_cms_bloque`, `rv_cms_version`, `rv_cms_media`,
`rv_cms_menu`, `rv_cms_config`.

Publicación por **snapshot**: editar un bloque no cambia lo que ve el público
hasta que alguien publica. `rv_cms_version` guarda el snapshot completo, así que
revertir es restaurar una fila.

---

## Convenciones

| Convención | Por qué |
|---|---|
| `"createdAt"`, `"updatedAt"`, `"deletedAt"` en comillas | Sequelize las genera en camelCase; el resto del esquema es `snake_case` |
| **Borrado lógico** en casi todo | Un donador borrado debe seguir siendo auditable |
| Índices únicos **parciales** `WHERE "deletedAt" IS NULL` | Una baja libera el valor: la misma persona puede volver a registrarse |
| `clock_timestamp()` en los triggers de `updatedAt` | `now()` devuelve el inicio de la transacción: dos filas actualizadas en la misma transacción tendrían la misma marca |
| Catálogos en tablas, no en enums | Cambiar un catálogo no requiere migración |

---

## Triggers

| Trigger | Qué hace |
|---|---|
| `tg_rv_auditoria_inmutable` | Rechaza UPDATE y DELETE sobre la bitácora |
| `tg_rv_consentimiento_inmutable` | Lo mismo para el consentimiento firmado |
| `tg_rv_revocacion_cascada` | **BEFORE INSERT OR UPDATE**: aplica la baja en cascada |
| `tg_rv_donador_sync_hla` | Sincroniza `disponible` cuando cambia el estatus o el ciclo del dato |
| `tg_*_updated` | `updatedAt` con `clock_timestamp()` |

La cascada de revocación vive en la base y no en la aplicación a propósito: así
ocurre aunque alguien inserte la revocación por SQL directo, sin pasar por la
API.

---

## Diagrama entidad-relación

```mermaid
erDiagram
    rv_donador ||--o{ rv_donador_hla : "codigo_registro"
    rv_donador ||--o{ rv_elegibilidad : ""
    rv_donador ||--o{ rv_consentimiento : ""
    rv_donador ||--o{ rv_donador_otp : ""
    rv_donador ||--o{ rv_donador_identificador : ""
    rv_donador ||--o{ rv_muestra : ""
    rv_donador ||--o{ rv_revocacion_consentimiento : ""
    rv_donador }o--|| rv_cat_sexo : ""
    rv_donador }o--o| rv_cat_municipio : ""
    rv_donador }o--o| rv_aviso_privacidad : ""

    rv_lote_tipificacion ||--o{ rv_donador_hla : ""
    rv_muestra ||--o{ rv_donador_hla : ""

    rv_busqueda ||--o{ rv_busqueda_resultado : ""
    rv_usuario ||--o{ rv_busqueda : ""
    rv_usuario ||--o{ rv_revelacion : ""

    rv_usuario ||--o{ rv_usuario_rol : ""
    rv_rol ||--o{ rv_usuario_rol : ""
    rv_rol ||--o{ rv_rol_permiso : ""
    rv_permiso ||--o{ rv_rol_permiso : ""
    rv_usuario ||--o{ rv_usuario_sesion : ""

    rv_solicitud_arco ||--o{ rv_revocacion_consentimiento : ""
    rv_retencion_politica ||--o{ rv_retencion_ejecucion : ""

    rv_cms_pagina ||--o{ rv_cms_bloque : ""
    rv_cms_pagina ||--o{ rv_cms_version : ""
```

`rv_donador` y `rv_donador_hla` se relacionan por `codigo_registro`, **no por
`id`**. Es lo que permite consultar el perfil genético sin tocar la tabla de
identidades.

---

## Cómo inspeccionar el esquema vivo

```bash
node scripts/sql.js "EXEC sp_help 'dbo.rv_donador'"
node scripts/sql.js "SELECT name, is_unique, filter_definition FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.rv_donador')"
node scripts/sql.js "SELECT * FROM vw_rv_cifrado_estado;"
node scripts/sql.js "SELECT * FROM vw_rv_permisos_efectivos WHERE usuario_id = 1;"
```

`pnpm verify:models` comprueba que los modelos de Sequelize coinciden con las
tablas reales. **`sync()` no se llama nunca**: el esquema lo define `sql/`, y
dejar que Sequelize lo altere sería perder los triggers, los índices parciales y
las restricciones que no sabe expresar.
