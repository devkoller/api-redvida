/* =============================================================================
   RedVidaMX · 025 · Plantilla de página (la landing con escena 3D)
   =============================================================================
   Una página del constructor puede llevar una PLANTILLA. Con `plantilla =
   'narrativa'` el sitio público la pinta sobre la escena 3D (la antigua landing
   `/propuesta-1`): el fondo, la esfera y la coreografía siguen en el código, y
   los 13 bloques de la página son los textos de las 13 escenas. El servidor
   rechaza guardar una versión que no respete esa estructura (ver
   `PLANTILLAS_PAGINA` en `paquetes/bloques`).

   La plantilla la pone `pnpm sitio:migrar-cms` al crear la página «Más
   información»; el panel no la cambia.

   Sin `CREATE OR ALTER` (2012): la vista se modifica con `ALTER VIEW`, que
   conserva a las vistas que dependen de ella.
   ============================================================================= */

ALTER TABLE dbo.rv_sitio_pagina ADD plantilla varchar(30) NULL;
GO

ALTER TABLE dbo.rv_sitio_pagina ADD CONSTRAINT ck_rv_sitio_pagina_plantilla
    CHECK (plantilla IS NULL OR plantilla IN ('narrativa'));
GO

/* Misma vista que la 024, más `plantilla`. */
ALTER VIEW dbo.rv_sitio_v_pagina_publicada AS
WITH visibles AS (
    SELECT p.id
    FROM dbo.rv_sitio_pagina p
    INNER JOIN dbo.rv_sitio s
            ON s.id = p.sitio_id
           AND s.estado = 'activo'
           AND s.deletedAt IS NULL
    WHERE p.padre_id IS NULL
      AND p.deletedAt IS NULL
      AND p.estado IN ('publicada','con_cambios')
      AND p.version_publicada_id IS NOT NULL
    UNION ALL
    SELECT h.id
    FROM dbo.rv_sitio_pagina h
    INNER JOIN visibles pa ON pa.id = h.padre_id
    WHERE h.deletedAt IS NULL
      AND h.estado IN ('publicada','con_cambios')
      AND h.version_publicada_id IS NOT NULL
)
SELECT
    p.sitio_id,
    s.clave               AS sitio_clave,
    p.id                  AS pagina_id,
    p.padre_id,
    p.slug,
    p.ruta,
    p.titulo_menu,
    p.orden,
    p.en_menu,
    p.es_inicio,
    p.plantilla,
    v.id                  AS version_id,
    v.titulo,
    v.descripcion,
    v.bloques,
    v.esquema_version,
    p.publicada_en
FROM visibles x
INNER JOIN dbo.rv_sitio_pagina p ON p.id = x.id
INNER JOIN dbo.rv_sitio s ON s.id = p.sitio_id
INNER JOIN dbo.rv_sitio_version v
        ON v.id = p.version_publicada_id
       AND v.pagina_id = p.id;
GO
