# Manual de administración

Para el equipo que opera el registro. No requiere conocimientos técnicos salvo
donde se indique.

---

## Entrar al panel

`https://redvidamx.mx/login`

Con usuario y contraseña. Si su rol exige verificación en dos pasos, después se
le pedirá el código de su aplicación de autenticación.

**La primera vez**, si su rol la exige y aún no la ha configurado, el sistema le
mostrará el código QR directamente al iniciar sesión. Escanéelo con Google
Authenticator, Authy o 1Password y guarde los diez códigos de respaldo: **no se
volverán a mostrar** y son la única forma de entrar si pierde el teléfono.

Los accesos y las consultas quedan registrados en la bitácora de auditoría.

---

## Los roles

| Rol | Qué puede hacer |
|---|---|
| `admin` | Todo. Verificación en dos pasos **obligatoria** |
| `operador_registro` | Consultar y editar el padrón, ver el tablero |
| `validador_clinico` | Padrón, HLA y búsquedas de compatibilidad. Dos pasos **obligatorio** |
| `editor_contenido` | Solo el sitio web. **No ve nada del padrón** |
| `oficial_privacidad` | Padrón, derechos ARCO, auditoría y retención |
| `consulta` | Solo lectura |

La navegación se ajusta al rol: cada persona ve únicamente las secciones que
puede usar.

> `editor_contenido` está deliberadamente aislado del padrón. Quien edita el
> sitio web no necesita ver datos de donadores, y no verlos es la única garantía
> real de que no los divulgue.

---

## Padrón de donadores

**Buscar.** Por código de registro o por CURP completa. No busca por nombre: eso
convertiría el padrón en algo explorable, y no lo es.

**Ficha del donador.** Datos personales, elegibilidad, consentimiento, perfil
HLA y muestras. Abrirla queda registrado en la bitácora.

**Cambiar el estatus.** Suspender o dar de baja exige un motivo. No es un
formalismo: una baja sin motivo es indefendible si la persona pregunta por qué.
Al dar de baja, sus perfiles HLA salen de las búsquedas automáticamente.

---

## Carga de tipificaciones HLA

`HLA → Cargar lote`. Acepta CSV y XLSX del laboratorio.

El sistema valida cada fila antes de guardar nada:

- Nomenclatura conforme al estándar de la OMS
- Que el código de registro exista
- Que los alelos sean coherentes

Las filas correctas se cargan; las que fallan se listan con el motivo, fila por
fila, para devolvérselas al laboratorio.

**Cargar el mismo archivo dos veces no duplica nada.** El lote se identifica por
su contenido, así que reenviarlo tras un corte de red es seguro.

---

## Búsqueda de compatibilidad

`Compatibilidad`. Se captura el perfil HLA del paciente y el criterio (8/8,
10/10 o 12/12).

Los resultados muestran **el código del donador, no su identidad**, con el grado
de coincidencia y el detalle de cada discordancia.

> **Es una herramienta de apoyo a la decisión.** El resultado es una lista
> ordenada de candidatos, no un dictamen. La decisión clínica es del equipo
> médico. Las coincidencias a baja resolución se marcan siempre como
> potenciales.

**Revelar la identidad** requiere el permiso `donador:reveal` y una
justificación de al menos 20 caracteres. Queda registrado con su nombre, la
fecha y el motivo. Es una operación excepcional, no un paso más del flujo.

---

## Derechos ARCO

`Derechos ARCO`. Las solicitudes llegan del formulario público con un folio.

**El semáforo indica el plazo:**

| | Significado |
|---|---|
| En plazo | Queda más de 3 días |
| Por vencer | 3 días o menos |
| Vencida | Se pasó el plazo legal |

**Antes de resolver hay que acreditar la identidad** de quien solicita. El
formulario público es abierto: cualquiera puede escribir el correo de otra
persona. Solo cuando esté seguro de que quien pide es la persona titular,
vincule la solicitud con su código de registro.

**Procesar una revocación** da de baja al donador de inmediato: su perfil sale
de todas las búsquedas. Hay que escribir `REVOCAR` para confirmarlo. No se
deshace desde el panel.

---

## Bitácora de auditoría

`Auditoría`. Requiere el permiso `admin:audit`.

Registra quién consultó o modificó qué, cuándo y desde dónde. Se filtra por
acción, entidad, usuario, fechas o texto libre, y se exporta a CSV.

**Nadie puede modificarla ni borrarla**, tampoco desde aquí ni con acceso
directo a la base. Es evidencia.

Las acciones que conviene revisar periódicamente:

| Acción | Por qué |
|---|---|
| `identidad_revelada` | Levantar un seudónimo es excepcional |
| `consentimiento_revocado` | Baja de un donador |
| `acceso_denegado` | Alguien intentando lo que no le corresponde |
| `auditoria_exportada` | Llevarse la bitácora entera |
| `retencion_aplicada` | Supresión de datos |

---

## Retención de datos

`Retención`. Define cuánto se conserva cada tipo de dato y qué se hace al
vencer.

**Nada se aplica sin simularlo antes.** El botón «Simular» muestra exactamente
qué registros se verían afectados, sin tocar nada. Solo después de revisar esa
lista se puede aplicar, y hay que escribir la palabra de confirmación.

Si los registros cambian entre la simulación y la aplicación, el sistema se
detiene y pide simular de nuevo. Revisar tres expedientes y borrar tres mil es
el accidente que esto evita.

Dos políticas están bloqueadas hasta que el área jurídica confirme su fundamento
legal. Se pueden simular, pero no aplicar.

---

## Contenido del sitio

`Contenido`. Permite cambiar textos, imágenes, cifras y preguntas frecuentes sin
tocar código.

**Editar no publica.** Los cambios quedan en borrador hasta que se pulsa
«Publicar»; entonces se genera una versión completa del sitio. Si algo sale mal,
«Revertir» restaura la versión anterior.

Las imágenes se validan por su contenido real, no por su extensión. Los archivos
SVG solo los puede subir `admin`, porque un SVG puede contener código.

---

## Mi cuenta

Menú de usuario → `Mi cuenta y seguridad`.

- Activar o desactivar la verificación en dos pasos
- Regenerar los códigos de respaldo (los anteriores dejan de servir)

El sistema avisa cuando quedan dos códigos o menos. Quedarse sin códigos y sin
teléfono significa no poder entrar.

---

## Respaldos *(requiere acceso al servidor)*

Corren automáticamente cada noche. Cada respaldo **se verifica** (`RESTORE VERIFYONLY`
con suma de comprobación) antes de darlo por bueno.

```bash
/opt/redvida/deploy/backup/respaldo.sh    # manual
tail -50 /var/log/redvida/respaldo.log    # revisar
```

Restaurar (lo hace quien administra la instancia de SQL Server; la base es la de
SIGMA, así que **nunca** se restaura sobre la base en uso sin coordinarlo):

```bash
gpg --decrypt redvida-AAAAMMDD-HHMMSS.bak.gpg > restaurar.bak
```

```sql
-- En una base NUEVA, para revisar antes de tocar nada:
RESTORE DATABASE Hcg_Cgi_restaurada FROM DISK = N'D:\ruta\restaurar.bak'
  WITH MOVE 'Hcg_Cgi' TO N'D:\datos\Hcg_Cgi_restaurada.mdf',
       MOVE 'Hcg_Cgi_log' TO N'D:\datos\Hcg_Cgi_restaurada.ldf';
```

> Las llaves de cifrado **no están en el respaldo**. Sin `DATA_ENCRYPTION_KEYS`,
> un respaldo restaurado tendrá las columnas sensibles ilegibles. Es el
> comportamiento correcto: guardar la llave junto al dato que protege anula el
> cifrado.

---

## Qué hacer si algo sale mal

| Situación | Qué hacer |
|---|---|
| Alguien no puede entrar | Ver si su cuenta está bloqueada por intentos fallidos (se libera en 15 min) |
| Perdió el teléfono y los códigos | Un `admin` debe restablecerle el segundo factor desde la base |
| Un lote HLA se cargó mal | Revisar la lista de errores; corregir en origen y volver a cargar |
| Sospecha de acceso indebido | Revisar la bitácora filtrando por esa persona; documentar en `rv_vulneracion` |
| El sitio público no refleja un cambio | Comprobar que se pulsó «Publicar» |
