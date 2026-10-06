# Seguridad y privacidad

Qué medidas hay, por qué, y qué obligación legal cubre cada una.

---

## Qué datos trata el sistema

| Categoría | Ejemplos | Naturaleza |
|---|---|---|
| Identificativos | Nombre, CURP, fecha de nacimiento | Personales |
| De contacto | Correo, teléfono, domicilio | Personales |
| **Genéticos** | Perfil HLA | **Sensibles** |
| De salud | Respuestas de elegibilidad | **Sensibles** |
| De navegación | IP, agente de usuario, rutas consultadas | Personales |

Los datos genéticos y de salud son **sensibles** en el sentido legal. Su
tratamiento exige consentimiento expreso, medidas reforzadas y una finalidad
acotada.

**El sistema no recolecta origen étnico**, aunque sea clínicamente relevante en
la búsqueda de donadores: es un dato sensible con base de licitud propia y no se
recoge sin una decisión institucional explícita.

---

## La medida principal: separación estructural

Identidad y genética viven en tablas distintas, unidas solo por un código
opaco:

```
rv_donador  ──  codigo_registro  ──  rv_donador_hla
(quién es)     (RVMX-XXXXXXXXXXXX)   (su perfil HLA)
```

El motor de compatibilidad opera **exclusivamente** sobre el lado genético. Una
búsqueda devuelve códigos, nunca nombres. Levantar el seudónimo requiere un
permiso aparte (`donador:reveal`), una justificación escrita, y queda auditado.

No es una capa de acceso: es la forma del modelo de datos. Aunque alguien
consiguiera acceso de lectura a `rv_donador_hla`, no obtendría a quién
corresponde cada perfil.

---

## Medidas por capa

### Datos en reposo

| Medida | Detalle |
|---|---|
| **Cifrado de columna** | AES-256-GCM sobre CURP, correo, teléfonos y domicilio |
| **Índice ciego** | HMAC-SHA256 con llave propia, para buscar sin descifrar |
| **Contraseñas** | bcrypt, coste 12 |
| **Tokens de sesión** | Solo se guarda el SHA-256 |
| **Códigos de respaldo MFA** | Hasheados; son credenciales completas |
| **Bitácora inmutable** | Sin UPDATE ni DELETE, por trigger **y** por privilegio |

El cifrado es **no determinista**: dos donadores con el mismo teléfono producen
textos cifrados distintos, así que nadie puede deducir coincidencias mirando la
base. El índice ciego sí es determinista —tiene que serlo para buscar— y por eso
lleva una llave separada: sin ella, el hash no se puede recalcular ni teniendo
la lista completa de CURP posibles.

GCM autentica: un valor alterado en la base no se descifra en silencio, falla.

### Datos en tránsito

TLS 1.2+ obligatorio, HSTS con `max-age` de dos años, redirección de HTTP,
OCSP stapling. Objetivo de calificación: **A o superior** en SSL Labs.

### Autenticación

| Medida | Detalle |
|---|---|
| JWT de acceso | 8 h, con issuer y audience verificados |
| Refresh rotatorio | Cada uso emite uno nuevo e invalida el anterior |
| **Detección de reúso** | Un refresh ya reemplazado revoca **toda la cadena** |
| Bloqueo por intentos | 5 fallos → 15 min |
| Política de contraseña | 12+ caracteres, variedad, sin palabras comunes |
| **MFA TOTP** | Obligatorio para `admin` y `validador_clinico` |
| Sin enumeración de cuentas | Mismo mensaje y mismo tiempo para usuario inexistente y contraseña incorrecta |

### Autorización

RBAC por permiso, no por rol: las rutas exigen `donador:reveal`, no «ser
admin». Añadir un rol no requiere tocar ninguna ruta.

Cada negativa se registra como `acceso_denegado` con el permiso que faltaba.

### Capa HTTP

CSP explícita, CORS por whitelist, límites de payload (2 MB JSON / 50 MB
archivo), rate limiting diferenciado, cabeceras de servidor ocultas.

Los archivos subidos se sirven con `Content-Security-Policy: default-src 'none';
sandbox`. Un SVG es un documento XML que puede contener `<script>`: el sandbox lo
neutraliza aunque lograra subirse.

### Subida de archivos

Tipo determinado por **magic bytes**, nunca por la extensión ni por el
`Content-Type`. Nombre generado por el servidor: el original se descarta por
completo. SVG restringido al rol que también puede insertar HTML libre.

---

## Cumplimiento de la ley de datos personales

El sistema opera **bajo ambos regímenes** —LFPDPPP para el sector privado y
LGPDPPSO para el público— cumpliendo en cada tema la obligación más estricta.
No es indecisión: es lo que permite avanzar mientras se define si el registro
queda en manos privadas o públicas (ver `BLOQUEANTES.md`).

> «Abarcar ambos regímenes» significa cumplir la obligación más estricta de cada
> tema. **No significa recolectar más datos.**

| Obligación | Cómo se cumple |
|---|---|
| Aviso de privacidad | Versionado, con vigencia, publicado y vinculado a cada consentimiento |
| Consentimiento expreso | Firma digital, hash del documento, constancia en PDF |
| Derechos ARCO | Módulo completo con folio, plazo y bandeja |
| **Revocación** | Efecto en cascada inmediato sobre las búsquedas |
| Plazos de respuesta | Configurables; se calculan en días hábiles |
| Medidas de seguridad | Este documento |
| Registro de vulneraciones | `rv_vulneracion` |
| Limitación de conservación | Políticas de retención con simulación obligatoria |
| Responsable identificable | `rv_config_cumplimiento` |

### El principio de minimización, aplicado

- El listado del padrón **no devuelve CURP ni correo**: solo el detalle, y ese
  acceso queda auditado.
- La consulta ARCO por folio devuelve estado y fechas, **no quién la presentó**.
- Los resultados de compatibilidad devuelven código, no identidad.
- `curp_indice` y `email_hash` **nunca salen de la API**.

---

## Auditoría

`rv_auditoria` registra quién hizo qué, cuándo, desde dónde, y —en las
modificaciones— el valor anterior y el posterior.

Se registra **el acceso, no solo la modificación**. La ley no pregunta solo
quién cambió un expediente sino quién lo consultó, y una consulta no deja rastro
en ningún lado si nadie la anota.

No se audita todo: los catálogos, el contenido público y las sondas de salud no
entran. Auditarlo todo llenaría la tabla de ruido y enterraría lo que importa.

Campos sensibles —contraseñas, tokens, CURP— se redactan antes de persistir.

---

## Procedimiento ante un incidente

1. **Contener.** Revocar sesiones (`DELETE FROM rv_usuario_sesion`), rotar
   `JWT_SECRET`, deshabilitar cuentas comprometidas.
2. **Documentar** en `rv_vulneracion`: fecha de detección y de ocurrencia, tipo,
   datos afectados, número de titulares.
3. **Investigar** con la bitácora: filtrar por usuario, rango de fechas y acción.
4. **Notificar.** La ley obliga a informar a los titulares afectados **sin
   dilación** cuando el incidente afecte significativamente sus derechos, y a la
   autoridad según el régimen aplicable.
5. **Corregir** y registrar las acciones en el mismo expediente.

> **El plazo de notificación no admite «lo revisamos el lunes».** Documentar el
> incidente el día que se detecta es también la evidencia de que se actuó a
> tiempo.

---

## Gestión de llaves

| Llave | Para qué | Si se pierde |
|---|---|---|
| `DATA_ENCRYPTION_KEYS` | Cifra los datos sensibles | **Los datos son irrecuperables** |
| `DATA_INDEX_KEY` | Índice de búsqueda | No se puede buscar por CURP; los datos siguen legibles |
| `JWT_SECRET` | Firma de tokens | Se invalidan todas las sesiones |
| Clave GPG del respaldo | Cifra los respaldos | Los respaldos anteriores son ilegibles |

**Rotación del cifrado.** Cada valor lleva delante la versión de llave que lo
produjo (`v1:…`). Rotar es añadir la llave nueva **al principio** de
`DATA_ENCRYPTION_KEYS`, conservando la anterior en la lista, y recifrar en
segundo plano. Sin ese prefijo habría que reescribir toda la tabla de golpe, que
es lo que hace que las rotaciones se pospongan indefinidamente.

Ninguna llave se guarda en el repositorio ni junto a los respaldos.

---

## Lo que falta antes de producción

1. Generar y custodiar las llaves de cifrado fuera del servidor.
2. Cambiar la contraseña del usuario `admin` inicial (el hash de la semilla es de una contraseña temporal conocida).
3. **Los textos legales siguen marcados como provisionales.** El registro no
   puede abrirse al público con ellos.
4. Confirmar el fundamento legal de dos políticas de retención.
5. Definir el responsable del tratamiento (B-1) y la relación con RNT/CENATRA
   (B-2). El sistema opera bajo ambos supuestos; la decisión se reduce a
   actualizar filas de configuración.

---

## Verificación

```bash
bash docs/api/e2e-rbac.sh        # permisos por rol
bash docs/api/e2e-cifrado.sh     # cifrado y no exposición
bash docs/api/e2e-auditoria.sh   # inmutabilidad de la bitácora
bash docs/api/e2e-hardening.sh   # cabeceras y límites
bash docs/api/e2e-arco.sh        # derechos y revocación en cascada
```
