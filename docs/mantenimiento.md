# Guía de mantenimiento

Para quien tome el código después. Explica cómo está organizado y **por qué**,
que es lo que no se deduce leyendo los archivos.

---

## Estructura

```
src/
├── config/          environment, conexión a la base, seguridad HTTP
├── core/            utilidades transversales: callback, auditoría, cifrado, Mailer
├── middlewares/     verifyToken, requirePermission, auditoría, honeypot
├── modules/         un directorio por dominio
│   └── <dominio>/
│       ├── models/              modelos de Sequelize
│       ├── services/            lógica de negocio
│       ├── <dominio>.routes.ts  rutas y traducción a HTTP
│       └── <dominio>.format.ts  validación y normalización
├── api/v1/routes/   router raíz: único lugar donde se monta un módulo
└── scripts/         herramientas de línea de comandos
```

## El contrato entre capas

```
ruta → controlador → servicio → modelo
```

| Capa | Responsabilidad | Qué NO hace |
|---|---|---|
| Ruta | Recibe, valida forma, traduce a HTTP | Lógica de negocio |
| Servicio | Lógica. Lanza `Error` con mensajes **estables en inglés** | Saber qué es un código HTTP |
| Modelo | Estructura y cifrado transparente | Reglas de negocio |

Los servicios lanzan `throw new Error("CURP already registered")` y la ruta lo
traduce a `409 · "Esta CURP ya está registrada"`. El servicio no sabe de HTTP y
el mensaje en español vive en un solo lugar.

**Todo pasa por `callback()`** (`core/utils/callback.ts`): unifica el formato de
respuesta, mide la duración y emite la línea de auditoría en consola. Una ruta
que no lo use rompe el contrato del cliente.

---

## Cómo agregar un módulo

1. `src/modules/<dominio>/` con `models/`, `services/`, `<dominio>.routes.ts`.
2. Registrar los modelos en `src/config/db/initModels/redvida.models.ts`.
3. Montar el router en `src/api/v1/routes/index.ts`. **Solo ahí.**
4. Si toca datos personales, añadir la ruta a `RUTAS_AUDITADAS` en
   `middlewares/audit.middleware.ts`.
5. Si necesita un permiso nuevo, añadirlo en una migración nueva de `migrations/` y a los roles que lo tengan.
6. Escribir `docs/api/e2e-<dominio>.sh` y añadirlo a `docs/api/suite.sh`.

---

## Cosas que hay que saber antes de tocar nada

### `sync()` no se llama nunca

El esquema lo definen las migraciones de `migrations/`. Dejar que Sequelize lo altere perdería los
triggers, los índices filtrados y las restricciones que no sabe expresar (y la base es compartida con SIGMA).
`pnpm verify:models` comprueba que los modelos coinciden con las tablas.

### Los campos sensibles son virtuales

`curp`, `email`, `telefono`, `celular` y `direccion` no existen como columnas:
son atributos virtuales que cifran al escribir y descifran al leer.

**Consecuencia:** no se pueden usar en un `where`. Para buscar por CURP se
filtra por `curp_indice`; por correo, con `email_hash`.

**Segunda consecuencia:** una consulta con `raw: true` los devuelve **sin
descifrar** —los getters solo corren sobre instancias del modelo— y además
expone `curp_indice`, que identifica a una persona de forma estable. Si necesita
`raw: true`, seleccione los atributos a mano.

### `module-alias` no se importa desde `server.ts`

Su configuración mapea `@` a `dist/`, correcto para el binario compilado.
Importarlo desde el código fuente hacía que `tsx` quedara sujeto al mismo mapeo
y el servidor de desarrollo sirviera el último build en vez del código actual —
un cambio no surtía efecto sin recompilar, sin ningún error visible. Se registra
por bandera en el script `start` y en `ecosystem.config.cjs`.

### Los interceptores del frontend van en dos sitios

`fetchApi` usa `axios.create()`, que **no hereda** los interceptores del axios
global; pero varias pantallas del panel llaman al global directamente.
Registrarlos en un solo lugar deja la mitad de las peticiones sin
`Authorization`.

### La cascada de revocación vive en la base

El trigger `tg_rv_revocacion_cascada` se dispara al insertar o actualizar en
`rv_revocacion_consentimiento`. Está en SQL Server y no en la aplicación a
propósito: así ocurre aunque alguien inserte la revocación por SQL directo.

### El GL String no se normaliza

`rv_donador_hla` guarda los alelos descompuestos para indexar **y** el
`gl_string` íntegro. Una ambigüedad genotípica que se pierda al normalizar no se
recupera, y en este dominio eso es un falso positivo clínico.

---

## Convenciones

| Convención | Nota |
|---|---|
| **Todo en español**: identificadores, comentarios, mensajes | Salvo los `Error` de los servicios, en inglés y estables |
| Tabuladores, comillas dobles, sin punto y coma | `.prettierrc` |
| Comentarios que explican **por qué** | El qué se lee en el código |
| Un `console.log` con prefijo `[modulo]` | Para poder filtrar el log |

---

## Comandos

```bash
pnpm dev                      # desarrollo
pnpm build && pnpm start      # producción
pnpm typecheck

pnpm test:curp                # 30 casos
pnpm test:hla                 # 65 casos
pnpm test:matching            # 27 casos
pnpm verify:models            # modelos contra tablas

bash docs/api/suite.sh        # batería completa (15 pruebas)
pnpm carga                    # pruebas de carga
pnpm carga:sembrar 5000       # padrón sintético

pnpm cifrado:llave            # generar llave
pnpm cifrado:migrar           # simulación
pnpm retencion:reporte        # qué venció (no aplica nada)
pnpm seed:usuarios            # usuarios de prueba (nunca en producción)
```

---

## Dependencias

| Paquete | Para qué | Al actualizar |
|---|---|---|
| `express` 5 | Servidor | Cambio mayor desde la 4: el manejo de errores async cambió |
| `sequelize` 6 | ORM | La 7 cambia la definición de modelos |
| `otplib` 13 | TOTP | **La 13 cambió a API funcional**: no existe `authenticator` |
| `jsonwebtoken` | Tokens | Vigilar avisos de seguridad |
| `bcryptjs` | Contraseñas | El coste 12 está fijado en el servicio |
| `helmet` 8 | Cabeceras | Los valores por omisión cambian entre mayores |
| `sharp` | Imágenes | Binarios nativos: revisar tras cambiar de Node |
| `exceljs`, `pdf-lib` | Exportación y PDF | |

**Node está fijado en 24 LTS** (`>=24 <25`). Subir de mayor requiere probar
`sharp` y los binarios nativos.

```bash
pnpm outdated
pnpm audit
```

Las de seguridad se aplican en cuanto salen. Las de funcionalidad, en ventana de
mantenimiento y con la batería de pruebas corriendo después.

---

## Deuda técnica conocida

| Qué | Por qué importa |
|---|---|
| Sin pruebas automatizadas del frontend | La verificación es manual. Playwright sería el siguiente paso |
| Los guiones e2e no hacen aserciones línea por línea | Detectan 5xx y regresiones, no validan cada campo |
| El emparejamiento HLA escala linealmente | A partir de ~30.000 donadores habrá que precalcular haplotipos. Ver [`pruebas-de-carga.md`](pruebas-de-carga.md) |
| Los tokens viven en `localStorage` | Una cookie `HttpOnly` sería mejor; requiere cambiar el flujo de refresh |
| Las columnas en claro siguen existiendo, vacías | Eliminarlas cuando la operación se estabilice (migración nueva con `ALTER TABLE ... DROP COLUMN`) |
| Sin métricas ni trazas | Solo logs. Con más carga hará falta observabilidad real |
