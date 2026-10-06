# Documentación de la API

**Base:** `https://redvidamx.mx/v1` · 74 endpoints en 12 módulos

Complementos de este documento:

- [`docs/api/redvida.http`](api/redvida.http) — colección ejecutable desde
  VS Code (REST Client) o IntelliJ
- [`docs/api/openapi.yaml`](api/openapi.yaml) — especificación OpenAPI 3.1
- [`docs/api/e2e-*.sh`](api/) — 12 guiones que ejercitan cada flujo completo

---

## Formato de respuesta

Todas las respuestas comparten el mismo sobre. El cliente lo desenvuelve una
sola vez y el resto de la aplicación trabaja con `data`.

```json
{
  "label": "OK",
  "message": "",
  "status": 200,
  "data": { },
  "cause": null,
  "name": ""
}
```

| Campo | Cuándo importa |
|---|---|
| `status` | Siempre. Repite el código HTTP para clientes que no lo exponen bien |
| `message` | En errores: texto en español, dirigido a la persona |
| `data` | En éxitos |
| `cause` | En errores de validación: lista de `{campo, mensaje}` |
| `meta` | En listados paginados |

### Códigos

| Código | Significado en esta API |
|---|---|
| 200 / 201 | Correcto |
| 400 | Datos inválidos. `cause` trae el detalle por campo |
| 401 | Sin sesión, o token expirado |
| 403 | Con sesión pero sin el permiso. `cause.permiso_requerido` lo nombra |
| 404 | No existe |
| 409 | Conflicto: CURP o correo ya registrados |
| 413 | Cuerpo demasiado grande |
| 423 | Cuenta bloqueada por intentos fallidos |
| 429 | Límite de peticiones |
| 500 | Error del servidor. Nunca expone la traza |

**Los errores de validación llegan todos juntos**, no de uno en uno:

```json
{
  "status": 400,
  "message": "La solicitud contiene 2 errores",
  "cause": [
    { "campo": "fecha_nacimiento",
      "mensaje": "La donación de células madre requiere tener entre 18 y 55 años…" },
    { "campo": "curp", "mensaje": "La CURP no es válida…" }
  ]
}
```

---

## Autenticación

`Authorization: Bearer <access_token>`

El token de acceso vive 8 h. El refresh **rota en cada uso**: si llega uno ya
reemplazado se asume robo y se revocan todas las sesiones del usuario.

### Inicio de sesión en dos pasos

`POST /auth/login` devuelve **una de dos cosas**:

```json
{ "access_token": "…", "refresh_token": "…", "usuario": { } }
```

```json
{ "mfa_requerido": true, "mfa_enrolado": true, "mfa_token": "…", "expira_en": "5m" }
```

Con `mfa_requerido`, el cliente pide el código y llama a
`POST /auth/mfa/verificar` con el `mfa_token` y el código. El `mfa_token` tiene
audiencia propia: **no sirve como token de acceso**.

Si `mfa_enrolado` es `false`, el rol exige segundo factor y la persona aún no lo
tiene: se enrola con `POST /auth/mfa/enrolar` usando el mismo `mfa_token`.

---

## Endpoints

### Públicos — sin sesión

| Método | Ruta | Qué hace |
|---|---|---|
| `GET` | `/health` | Estado del servicio y de la base |
| `GET` | `/catalogos/:tipo` | Catálogo por clave |
| `GET` | `/catalogos/paises/:paisId/estados` | Estados de un país |
| `GET` | `/catalogos/estados/:estadoId/municipios` | Municipios de un estado |
| `POST` | `/donadores` | **Alta de donador** |
| `POST` | `/donadores/request-otp` | Reenviar código de verificación |
| `POST` | `/donadores/verify-otp` | Verificar el correo |
| `GET` | `/donadores/elegibilidad/cuestionario` | Preguntas de elegibilidad |
| `POST` | `/donadores/elegibilidad` | Evaluar elegibilidad |
| `GET` | `/donadores/estatus/:codigo` | Avance del registro por código |
| `GET` | `/consentimiento/vigente` | Documento vigente |
| `POST` | `/consentimiento/aceptar` | Aceptar con firma |
| `GET` | `/consentimiento/constancia/:id` | Constancia en PDF |
| `GET` | `/cumplimiento/aviso-privacidad` | Aviso vigente |
| `GET` | `/contenido/:slug` | Contenido publicado (cacheable, con ETag) |
| `GET` | `/arco/derechos` | Catálogo de derechos ARCO |
| `POST` | `/arco/solicitud` | **Presentar una solicitud ARCO** |
| `GET` | `/arco/solicitud/:folio` | Consultar por folio |
| `POST` | `/auth/login` | Iniciar sesión |
| `POST` | `/auth/refresh` | Rotar el refresh |
| `POST` | `/auth/mfa/verificar` | Segundo factor |

### Con sesión

| Método | Ruta | Permiso |
|---|---|---|
| `GET` | `/admin/donadores` | `donador:read` |
| `GET` | `/admin/donadores/:codigo` | `donador:read` |
| `PATCH` | `/admin/donadores/:codigo/estatus` | `donador:write` |
| `GET` | `/admin/dashboard` | `dashboard:read` |
| `GET` | `/admin/auditoria` | `admin:audit` |
| `GET` | `/admin/auditoria/facetas` | `admin:audit` |
| `GET` | `/admin/auditoria/exportar` | `admin:audit` |
| `POST` | `/hla/lotes` | `hla:write` |
| `GET` | `/hla/lotes` · `/hla/lotes/:id` · `/hla/lotes/:id/errores` | `hla:read` |
| `GET` | `/hla/donador/:codigo` · `/hla/donador/:codigo/trazabilidad` | `hla:read` |
| `POST` | `/hla/donador/:codigo` | `hla:write` |
| `GET` | `/muestras` · `/muestras/donador/:codigo` | `hla:read` |
| `POST` | `/compatibilidad/buscar` | `busqueda:execute` |
| `GET` | `/compatibilidad/historial` · `/:busquedaId` | `busqueda:read` |
| `POST` | `/compatibilidad/revelar/:codigo` | **`donador:reveal`** |
| `GET` | `/cms/paginas` · `/paginas/:id/bloques` · `/versiones` | `cms:read` |
| `POST`/`PATCH`/`DELETE` | `/cms/bloques…` · `/cms/media` | `cms:write` |
| `POST` | `/cms/paginas/:id/publicar` · `/revertir/:versionId` | `cms:publish` |
| `GET` | `/arco` · `/arco/resumen` | `arco:read` |
| `PATCH` | `/arco/:id` · `POST /arco/:id/revocar` | `arco:resolve` |
| `GET` | `/cumplimiento/estado` · `/retencion/*` | `admin:audit` |
| `GET`/`POST` | `/auth/perfil` · `/auth/mfa/*` · `/auth/cambiar-password` | solo sesión |

---

## Los cuatro flujos principales

### Registro de un donador

```
POST /donadores                      → 201 { codigo_registro, otp_enviado }
POST /donadores/verify-otp           → 200 { estatus: "verificado" }
GET  /donadores/elegibilidad/cuestionario
POST /donadores/elegibilidad         → 201 { resultado: "apto" | "no_apto_temporal" | … }
GET  /consentimiento/vigente
POST /consentimiento/aceptar         → 201 { hash_documento, pdf }
```

El `codigo_registro` (`RVMX-` + 12 caracteres) es **el único identificador que
se le entrega a la persona**. No revela nada sobre ella y es la clave que une
su identidad con su perfil genético sin que ninguna consulta necesite ambos.

### Ingesta HLA

```
POST /hla/lotes        multipart, campo `archivo` (CSV/XLSX)
                       → 201 { lote_id, filas_ok, filas_error }
GET  /hla/lotes/:id/errores
```

Reenviar el mismo archivo no duplica nada: el lote se identifica por el hash del
contenido.

### Búsqueda de compatibilidad

```
POST /compatibilidad/buscar
{ "hla_paciente": { "A": ["02:01","11:01"], … }, "criterio": "10/10" }
→ 200 { resultados: [ { codigo_registro, grado: "9/10", detalle: […] } ] }
```

Los resultados traen **código, no identidad**. Para saber quién es hace falta
`POST /compatibilidad/revelar/:codigo` con una justificación de al menos 20
caracteres, y esa revelación queda auditada con nombre y motivo.

### Derechos ARCO

```
POST /arco/solicitud                 → 201 { folio: "ARCO-2026-XXXXXXXX", fecha_limite_respuesta }
GET  /arco/solicitud/:folio          → estado, sin revelar quién la presentó
PATCH /arco/:id                      → resolver (arco:resolve)
POST /arco/:id/revocar               → baja en cascada
```

---

## Límites

| Superficie | Límite | Ventana |
|---|---|---|
| Anónimo, general | 300 | 15 min por IP |
| Autenticado | 2000 | 15 min **por usuario** |
| Registro y OTP | 20 | 15 min por IP |
| Login | 10 | 15 min por IP |
| Solicitud ARCO | 10 | 15 min por IP |
| Consulta por folio | 30 | 15 min por IP |

Al autenticado se le cuenta por usuario y no por IP porque varias personas del
mismo hospital comparten salida a internet.

Cuerpo JSON: **2 MB**. Archivos subidos: **50 MB**.
