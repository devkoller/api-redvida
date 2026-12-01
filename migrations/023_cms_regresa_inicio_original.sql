/* =============================================================================
   RedVidaMX · 023 · Regresa la portada original («Inicio» de bloques)
   =============================================================================
   Revierte la 022. `/` vuelve a mostrar la portada de bloques del CMS (página
   `inicio`); la landing narrativa sigue disponible en `/propuesta-1`.

   La 022 hizo una baja **lógica** de `inicio`, así que aquí solo se reactiva:
   sus bloques y versiones publicadas siguen en la base. Se toma la baja más
   reciente y solo si no hay otra página `inicio` viva (el índice
   `ux_rv_cms_pagina_slug` no permite dos).

   La página `propuesta-1` recupera el título que le dio la 020.
   ============================================================================= */

UPDATE dbo.rv_cms_pagina
   SET deletedAt = NULL, activo = 1, updatedAt = SYSDATETIMEOFFSET()
 WHERE id = (SELECT TOP 1 x.id
               FROM dbo.rv_cms_pagina x
              WHERE x.slug = N'inicio' AND x.deletedAt IS NOT NULL
              ORDER BY x.deletedAt DESC)
   AND NOT EXISTS (SELECT 1 FROM dbo.rv_cms_pagina y WHERE y.slug = N'inicio' AND y.deletedAt IS NULL);
GO

UPDATE dbo.rv_cms_pagina
   SET titulo = N'RedVida — Landing narrativa', updatedAt = SYSDATETIMEOFFSET()
 WHERE slug = N'propuesta-1' AND deletedAt IS NULL AND titulo = N'Inicio';
GO
