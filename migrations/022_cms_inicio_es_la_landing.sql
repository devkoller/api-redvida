/* =============================================================================
   RedVidaMX · 022 · La landing narrativa pasa a ser «Inicio»
   =============================================================================
   `/` ahora muestra la landing narrativa, cuyos textos viven en la página
   `propuesta-1` del CMS. La página `inicio` (la portada de bloques anterior)
   ya no se muestra en ningún lado, así que se da de baja y la landing toma su
   nombre en el panel.

   Baja **lógica** (`deletedAt`): nada se borra, y se puede revertir poniendo
   `deletedAt = NULL` y `activo = 1`. El slug `propuesta-1` se conserva: es un
   identificador interno que usa el sitio para pedir sus textos.

   Si las preguntas frecuentes siguen dentro de la página `inicio` y todavía no
   se pasaron a `preguntas`, ejecute `pnpm separar:faq --aplicar` ANTES de esta
   migración: después de la baja, `inicio` ya no se encuentra.
   ============================================================================= */

UPDATE dbo.rv_cms_pagina
   SET deletedAt = SYSDATETIMEOFFSET(), activo = 0, updatedAt = SYSDATETIMEOFFSET()
 WHERE slug = N'inicio' AND deletedAt IS NULL;
GO

UPDATE dbo.rv_cms_pagina
   SET titulo = N'Inicio', updatedAt = SYSDATETIMEOFFSET()
 WHERE slug = N'propuesta-1' AND deletedAt IS NULL;
GO
