/* =============================================================================
   RedVidaMX · 026 · Noticias y boletines
   =============================================================================
   Una noticia es una página del constructor con `plantilla = 'noticia'`, hija de
   una página «Noticias». Su contenido es libre (texto con imágenes, galerías,
   documentos…) y el bloque «Noticias» la lista sola en cuanto se publica.

   Lo propio de una noticia va en la VERSIÓN (se versiona con el contenido y solo
   se ve al publicar):
     firma              autor que se muestra («Por …»)
     fecha_nota         fecha de la nota; ordena las listas (si falta, la de publicación)
     imagen_archivo_id  portada; también es la imagen al compartir en redes
   La descripción breve para redes ya existe: `descripcion` de la versión.

   La portada se registra además en rv_sitio_version_archivo al guardar, para que
   la vista de archivos públicos la libere al publicar.
   ============================================================================= */

ALTER TABLE dbo.rv_sitio_version ADD
    firma             nvarchar(200) NULL,
    fecha_nota        date          NULL,
    imagen_archivo_id int           NULL;
GO

ALTER TABLE dbo.rv_sitio_version ADD CONSTRAINT fk_rv_sitio_version_imagen
    FOREIGN KEY (imagen_archivo_id) REFERENCES dbo.rv_sitio_archivo (id);
GO

ALTER TABLE dbo.rv_sitio_pagina DROP CONSTRAINT ck_rv_sitio_pagina_plantilla;
GO

ALTER TABLE dbo.rv_sitio_pagina ADD CONSTRAINT ck_rv_sitio_pagina_plantilla
    CHECK (plantilla IS NULL OR plantilla IN ('narrativa','noticia'));
GO

/* Misma vista que la 025, más los datos de la noticia. */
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
    v.firma,
    v.fecha_nota,
    v.imagen_archivo_id,
    p.publicada_en
FROM visibles x
INNER JOIN dbo.rv_sitio_pagina p ON p.id = x.id
INNER JOIN dbo.rv_sitio s ON s.id = p.sitio_id
INNER JOIN dbo.rv_sitio_version v
        ON v.id = p.version_publicada_id
       AND v.pagina_id = p.id;
GO
