# Pruebas de carga · RV-9.3

**Fecha:** 3 de agosto de 2026
**Entorno:** macOS, Node 24, PostgreSQL 16 (la base de entonces), todo en la misma máquina, **una sola
instancia** del servidor.

> **Nota:** estas cifras se midieron contra PostgreSQL, antes de migrar a SQL Server. Hay que
> **repetirlas** (`pnpm carga:sembrar`, `pnpm carga`) contra SQL Server antes de fiarse de ellas.
**Padrón:** 5.400 donadores con perfil HLA completo (25.000 filas en
`rv_donador_hla`), sembrados con `pnpm carga:sembrar 5000`.

```bash
pnpm carga:sembrar 5000   # padrón sintético
pnpm carga                # los cuatro escenarios
pnpm carga busqueda       # uno solo
pnpm carga:sembrar --limpiar
```

## Resultados

| Escenario | Concurrencia | Peticiones | Éxito | p50 | p95 | Objetivo | |
|---|---|---|---|---|---|---|---|
| Registro público | 200 | 200 | 195/200 | 309 ms | **397 ms** | < 2000 ms | ✓ |
| Búsqueda 10/10 | 1 | 30 | 30/30 | 21 ms | **31 ms** | < 800 ms | ✓ |
| Búsqueda 10/10 | 50 | 200 | 200/200 | 477 ms | **591 ms** | < 800 ms | ✓ |
| Lectura del padrón | 30 | 300 | 300/300 | 18 ms | **24 ms** | < 800 ms | ✓ |

Sin respuestas 5xx ni conexiones rechazadas en ningún escenario.

Los 5 fallos del registro son colisiones de CURP entre los datos sintéticos
—generación aleatoria sobre un espacio acotado—, no errores del servidor:
responde 409 correctamente.

## Lo que dicen los números

**El cuello de botella no es la base de datos.** El prefiltro de compatibilidad
—el `INTERSECT` sobre A y DRB1— resuelve en **4,8 ms** usando los índices
parciales `ix_rv_hla_match_a1` y `ix_rv_hla_match_a2`:

```
HashSetOp Intersect  (actual time=4.738..4.855 rows=984)
  ->  Bitmap Index Scan on ix_rv_hla_match_a1  (actual time=0.062 rows=591)
  ->  Bitmap Index Scan on ix_rv_hla_match_a2  (actual time=0.038 rows=636)
```

**El cuello de botella es un solo hilo de JavaScript.** La comparación entre los
dos escenarios de búsqueda lo aísla:

| | Serial | 50 concurrentes | Factor |
|---|---|---|---|
| p50 | 21 ms | 477 ms | ×23 |
| p95 | 31 ms | 591 ms | ×19 |
| Throughput | 42 req/s | 99,5 req/s | ×2,4 |

Una búsqueda cuesta 21 ms, de los que ~5 ms son SQL y ~16 ms son trabajo en
memoria: interpretar la nomenclatura de cada alelo y emparejar 984 candidatos
contra el perfil del paciente. Ese trabajo es CPU y Node lo ejecuta en un solo
hilo, así que 50 búsquedas simultáneas se **encolan**: la latencia crece
proporcionalmente mientras el throughput apenas mejora.

No es un defecto del algoritmo. Es la consecuencia esperada de servir trabajo
CPU-intensivo desde un proceso único, y se resuelve con instancias, no con
código.

## Consecuencia para el despliegue

**PM2 en modo cluster.** Cada instancia atiende su propia cola, así que la
concurrencia efectiva se multiplica por el número de instancias. Con 4:

- concurrencia efectiva 50 → ~12,5 por instancia
- p95 estimado ~150 ms, con margen cómodo sobre el objetivo de 800 ms

Está configurado así en [`ecosystem.config.cjs`](../ecosystem.config.cjs).

**El pool de conexiones acompaña.** Está en `max: 10` por instancia
(`src/config/db/redvida.ts`). Con 4 instancias son 40 conexiones contra
SQL Server (que comparte con SIGMA): conviene acordar con quien administra la instancia cuántas conexiones puede abrir RedVida.
Si se sube el número de instancias hay que revisar esa cuenta: quedarse sin
conexiones se manifiesta como timeouts intermitentes difíciles de diagnosticar.

## Cómo crecerá esto

El prefiltro devuelve ~18% del padrón (984 de 5.400) para un perfil típico. Esa
proporción depende de la frecuencia de los alelos, no del tamaño, así que el
trabajo en memoria **crece linealmente** con el padrón:

| Padrón | Candidatos estimados | Coste por búsqueda | p95 con 50 concurrentes, 4 instancias |
|---|---|---|---|
| 5.400 | ~980 | 21 ms | ~150 ms |
| 20.000 | ~3.600 | ~70 ms | ~500 ms |
| 50.000 | ~9.000 | ~170 ms | ~1,2 s ⚠ |

**A partir de unos 30.000 donadores habrá que cambiar de enfoque.** El plan ya
lo anticipa en el riesgo #3 y apunta la ruta: precalcular haplotipos o mover el
emparejamiento a la base. No hace falta ahora —el registro arranca desde cero—
pero conviene medirlo de nuevo al llegar a 20.000 y no esperar a que aparezcan
quejas de lentitud.

## Lo que estas pruebas no cubren

- **Un entorno de producción real.** Todo corrió en una sola máquina, sin red de
  por medio, sin TLS y sin Nginx. Las cifras son un límite superior optimista
  para la latencia de aplicación y no incluyen el coste de la red.
- **Ingesta de un lote grande.** El plan menciona 5.000 tipificaciones por lote.
  El sembrador inserta esa cantidad en 3,5 s por SQL directo, pero eso no mide
  el parser ni la validación, que es donde estaría el coste real. Queda
  pendiente medir la ruta completa de `POST /hla/lotes` con un archivo de ese
  tamaño.
- **Carga sostenida.** Son ráfagas de segundos. No dicen nada sobre fugas de
  memoria ni sobre degradación tras horas de operación.
