# redvida-server

API de **RedVidaMX** — Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas.

Node 24 LTS · Express 5 · TypeScript estricto · Sequelize 6 · SQL Server 2012+ (base `Hcg_Cgi`, como el resto de SIGMA)

> **Nota sobre la versión de Node.** El plan de implementación fija Node 20, pero su ventana de mantenimiento terminó en abril de 2026: hoy ya no recibe parches de seguridad, lo cual es inaceptable en una API pública que maneja datos personales sensibles. Se fija **Node 24** (LTS activo), que además es lo que ya corre en el equipo de desarrollo. `engines` y `.nvmrc` lo reflejan.

> Estado: **Sprints 1 y 2 completos.** Cimientos (39 tablas migradas, núcleo, `/v1/health`) y el ciclo de registro del donador: catálogos, alta con validación de CURP, verificación por OTP, cuestionario de elegibilidad y consulta pública de avance.

> ### ⛔ Antes de tocar cumplimiento normativo
>
> Hay **dos bloqueantes institucionales abiertos** que condicionan el aviso de privacidad, los plazos
> de ARCO, las políticas de retención y los identificadores de intercambio. Leer
> **[`../BLOQUEANTES.md`](../BLOQUEANTES.md)** antes de implementar cualquier cosa de esas áreas.
> Los valores que hoy están en la base son marcadores de posición, no decisiones tomadas.

---

## Puesta en marcha

```bash
nvm use          # Node 24 (.nvmrc)
pnpm install
cp .env.example .env
```

Ajustar en `.env` las credenciales de SQL Server (`DB_HOST`, `DB_USER`, `DB_PASSWORD`; el `.env.example` trae los demás valores). **`10.2.1.99` es desarrollo y `10.2.1.9` es producción**: revisa contra cuál vas antes de migrar.

Crear las tablas `rv_*` en `dbo` (la base ya existe: es la rectora de SIGMA, no se crea):

```bash
pnpm db:dry-run   # ejecuta todo el DDL y lo deshace: valida sin dejar rastro
pnpm db:migrate   # aplica las migraciones pendientes de migrations/
pnpm db:status    # qué está aplicado y qué falta
```

Comprobar que todo quedó bien:

```bash
pnpm verify:models   # los modelos coinciden con las tablas
pnpm verify:db       # triggers, índices, JSON y SQL de los servicios funcionan (todo se revierte)
```

Arrancar:

```bash
pnpm dev
```

```bash
curl localhost:3000/v1/health
```

---

## Scripts

| Script | Qué hace |
|---|---|
| `pnpm dev` | `tsx watch src/server.ts` — un solo proceso, recarga al guardar |
| `pnpm build` | `tsc` → `dist/` |
| `pnpm start` | `node dist/server.js` |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm db:migrate` | Aplica las migraciones SQL pendientes (`migrations/NNN_*.sql`) |
| `pnpm db:status` | Lista migraciones aplicadas y pendientes |
| `pnpm db:dry-run` | Ejecuta las pendientes en una transacción que siempre se deshace |
| `pnpm verify:models` | Contrasta los modelos contra el esquema real |
| `pnpm verify:db` | Prueba de humo de triggers, índices y SQL contra la base (todo se revierte) |
| `pnpm test:curp` | Batería de validación de CURP y edad (31 casos, sin base de datos) |

---

## El esquema es la fuente de verdad, no `sync()`

El esquema vive en `migrations/` (T-SQL numerado, convención de SIGMA) y **`sequelize.sync()` no debe llamarse nunca** contra esta base, que además es compartida con SIGMA. Los índices únicos filtrados, los triggers de inmutabilidad y la cascada de revocación no se pueden expresar de forma fiel desde el modelo, y son justo las garantías que no pueden perderse.

Todo cambio de esquema es una migración nueva (`012_...sql`, `013_...`); las ya aplicadas no se editan. `pnpm db:migrate` lleva la cuenta en `dbo.rv_schema_migrations`. Las decisiones de traducción desde PostgreSQL están en [`migrations/README.md`](migrations/README.md).

Como nada garantiza por sí solo que los modelos sigan coincidiendo con las tablas, existe `pnpm verify:models`: compara columna por columna en ambos sentidos y falla con código de salida 1 si hay discrepancias. Conviene correrlo en CI después de aplicar el esquema.

### Tres cosas que hay que saber antes de tocar un modelo

1. **No declarar `unique: true` en los atributos.** La unicidad vive en índices *filtrados* del DDL (`WHERE deletedAt IS NULL`) para que una persona dada de baja pueda volver a registrarse. Declararla en el modelo crearía una restricción total que rompe ese comportamiento.

2. **Tres tablas son inmutables y no admiten `paranoid`:** `rv_consentimiento`, `rv_auditoria` y `rv_revelacion`. Un trigger bloquea todo `UPDATE` y `DELETE`, y el borrado lógico de Sequelize *es* un `UPDATE`. Van con `paranoid: false` y `updatedAt: false`. Sus columnas `updatedAt`/`deletedAt` existen por uniformidad de esquema pero nunca cambian; `verify:models` las conoce y no las reporta.

3. **`RV_DONADOR.codigo_registro` se genera en Node** (`generarCodigoRegistro()`), como `defaultValue` del modelo: SQL Server no permite funciones aleatorias dentro de una UDF, así que no hay equivalente de `fn_generar_codigo_registro()`. La columna conserva un `DEFAULT` con `NEWID()` para altas por SQL directo.

4. **Las columnas JSON son `NVARCHAR(MAX)`** (2012 no tiene tipo JSON). Se declaran con `columnaJson()` de `src/config/db/columnas.ts`: el modelo serializa y parsea solo, también con `raw: true`. En SQL directo (`sequelize.query`) llegan como texto: usar `parsearJson()`. No se puede filtrar por el contenido.

5. **Todos los modelos llevan `hasTrigger: true`** (ya va en el `define` global): sin eso Sequelize genera un `INSERT ... OUTPUT` que SQL Server rechaza contra tablas con triggers.

6. **Fechas:** los timestamps son `datetimeoffset` (equivalente a `timestamptz`) y `date` se lee con `useUTC: false` para que `fecha_nacimiento` no retroceda un día.

---

## API v1

Colección de pruebas versionada en [`docs/api/redvida.http`](docs/api/redvida.http) — es el contrato que consume `redvida-webapp`. El recorrido completo por HTTP se ejecuta con:

```bash
bash docs/api/e2e-registro.sh
```

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/v1/health` | pública |
| GET | `/v1/catalogos/:tipo` | pública · caché 10 min |
| GET | `/v1/catalogos/paises/:paisId/estados` | pública · caché 10 min |
| GET | `/v1/catalogos/estados/:estadoId/municipios` | pública · caché 10 min |
| POST | `/v1/donadores` | pública · rate limit estricto |
| POST | `/v1/donadores/request-otp` | pública · rate limit estricto |
| POST | `/v1/donadores/verify-otp` | pública · rate limit de verificación |
| GET | `/v1/donadores/elegibilidad/cuestionario` | pública |
| POST | `/v1/donadores/elegibilidad` | pública (posterior al OTP) |
| GET | `/v1/donadores/elegibilidad/actual?donador_id=` | pública (posterior al OTP) |
| GET | `/v1/donadores/estatus/:codigo` | pública |
| PATCH | `/v1/donadores/:id/activar` | ⚠️ **sin auth todavía** — ver abajo |

> ### ⚠️ `PATCH /v1/donadores/:id/activar` aún no exige autenticación
>
> `verifyToken` + `requireRole("admin")` llegan en el Sprint 8 (RV-8.1). Hasta entonces esta ruta **no debe exponerse fuera de la red interna**. Está marcada con `TODO(RV-8.1)` en [`donadores.routes.ts`](src/modules/donadores/donadores.routes.ts).

### Decisiones del ciclo de registro

- **El OTP se emite fuera de la transacción del alta.** Si el SMTP falla, el registro ya es válido y la persona puede pedir un reenvío; meterlo dentro haría que un servidor de correo caído revirtiera un alta correcta.
- **`request-otp` responde igual exista o no el correo.** Es un endpoint público: si distinguiera los casos, serviría para averiguar qué correos están registrados en un padrón de datos de salud.
- **Agotar los 5 intentos quema el OTP.** Reintentar exige pedir uno nuevo, que es lo que hace inviable la fuerza bruta sobre seis dígitos.
- **La elegibilidad nunca se sobrescribe.** Cada evaluación inserta una fila; la vigente es la más reciente. El histórico es lo que permite explicar meses después por qué alguien quedó diferido, con las respuestas exactas y la versión del cuestionario que contestó.
- **Un diferimiento temporal deja el estatus en `verificado`**, no en `suspendido`: la persona debe poder volver a evaluarse cuando venza el bloqueo sin repetir el alta.
- **Las validaciones acumulan todos los errores** y responden 400 con la lista completa. Devolverlos de uno en uno obliga a reenviar el formulario quince veces.

> ### ⚠️ Los criterios de elegibilidad están pendientes de firma clínica
>
> [`elegibilidad.rules.ts`](src/modules/donadores/services/elegibilidad.rules.ts) contiene los criterios que propone el plan (RV-2.5), **no validados aún por el responsable clínico** (riesgo 2 del plan). Están en un archivo declarativo y versionado para que ajustarlos sea un diff revisable y no una migración. Al cambiar cualquier regla hay que **subir `VERSION_CUESTIONARIO`**: cada evaluación guarda la versión con la que se contestó, y sin eso el histórico deja de ser interpretable.

---

## Contrato de capas — regla no negociable

```
routes  →  controller  →  service  →  models
```

- **`routes`** no conoce Sequelize. Solo enruta y valida.
- **`controller`** no conoce Express (recibe `ControllerInput`, devuelve `ControllerResult`) ni consulta la base. Traduce errores de negocio a códigos HTTP y mensajes **en español**.
- **`service`** concentra la lógica y es el único que toca modelos. Lanza `Error` con mensajes técnicos estables **en inglés** (`"Donador not found"`), que el controller mapea.
- **`models`** solo define la tabla.

Este contrato es lo que permite que `callback()` envuelva todo de forma uniforme y que los servicios sean probables sin levantar Express.

Anatomía de un módulo (`src/modules/<dominio>/`):

```
donadores/
├── donadores.routes.ts       # endpoints, validación, delega vía callback()
├── donadores.controller.ts   # clase; métodos bindeados + wrappers *Http
├── donadores.validation.ts   # middlewares de validación de payload
├── donadores.format.ts       # normalización (CURP, fechas…)
├── services/
│   └── donadores.service.ts  # toda la lógica de negocio y acceso a datos
└── models/
    └── RV_DONADOR.ts
```

---

## Configuración

**Ningún archivo fuera de `src/config/` lee `process.env`.** Se importa `environment`. Arrancar sin `.env` usa defaults de desarrollo y no truena; en producción `assertProductionSecrets()` aborta el arranque si falta `JWT_SECRET`, `DB_PASSWORD`, `CORS_WHITELIST` o `MAIL_HOST`.

Ver `.env.example` para el listado completo.

---

## Separación identidad ↔ genética

No es una capa de permisos que se pueda olvidar aplicar: es estructural.

```
  rv_donador                      rv_donador_hla
  ┌────────────────┐              ┌──────────────────┐
  │ id             │              │ codigo_registro  │ ←── se une por CÓDIGO,
  │ nombre, curp   │              │ locus, alelos    │     no por id
  │ codigo_registro│──────────────│ disponible       │
  └────────────────┘   (opaco)    └──────────────────┘
   DATOS PERSONALES                 DATOS GENÉTICOS
```

El motor de compatibilidad consulta **solo** `rv_donador_hla` y devuelve códigos. Resolver un código a una persona real es un endpoint aparte, con permiso `donador:reveal`, justificación obligatoria de al menos 20 caracteres y registro en `rv_revelacion` (tabla inmutable).

Dos capas de protección: estructural (sin datos personales en la tabla genética) y aplicación (el motor solo consulta `rv_donador_hla`; resolver un código a una persona exige permiso, justificación y queda registrado).

---

## Estructura

```
src/
├── app.ts                  # helmet, cors, json, fileupload, rate limit, /public
├── server.ts               # entrypoint: valida secretos, conecta, escucha
├── api/v1/routes/          # router raíz; monta cada módulo
├── config/
│   ├── environment.ts      # única puerta a process.env
│   └── db/
│       ├── redvida.ts      # instancia Sequelize + authenticate()
│       └── initModels/     # registra los 39 modelos y sus asociaciones
├── core/
│   ├── errors/apiError.ts
│   └── utils/              # callback, Responses, helpers, Mailer, auditLogger
├── middlewares/
├── modules/                # catalogos · donadores · consentimiento · hla
│   └── <dominio>/models/   # compatibilidad · cumplimiento · cms · admin
├── scripts/verify-models.ts
└── types/
```

---

## Definición de Terminado

1. `pnpm typecheck` sin errores.
2. `pnpm verify:models` sin discrepancias.
3. Endpoints probados manualmente.
4. Sin secretos en el código; todo por `.env`, con `.env.example` actualizado.
5. Commit convencional referenciando el ID de tarea (`feat(RV-2.3): …`).
6. Si toca datos personales → registro en `rv_auditoria` verificado.
