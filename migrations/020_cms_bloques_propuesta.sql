/* =============================================================================
   RedVidaMX · 020 · Bloques de la landing narrativa y su página en el CMS
   =============================================================================
   La propuesta `/propuesta-1` pasa a leer su contenido del CMS. Para eso:
     1. se amplía `ck_rv_cms_bloque_tipo` con los tipos nuevos
        (`manifiesto`, `texto_apartados`, `lista`, `cierre`);
     2. se da de alta la página `propuesta-1` (editable).
   Los bloques se siembran con `pnpm seed:propuesta` (usa el servicio del CMS,
   que valida y sanitiza el contenido).
   ============================================================================= */

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'ck_rv_cms_bloque_tipo')
    ALTER TABLE dbo.rv_cms_bloque DROP CONSTRAINT ck_rv_cms_bloque_tipo;
GO

ALTER TABLE dbo.rv_cms_bloque ADD CONSTRAINT ck_rv_cms_bloque_tipo CHECK (tipo IN (
    'hero','texto','texto_imagen','estadisticas','timeline',
    'tarjetas','testimonios','faq','cta','galeria','html',
    'manifiesto','texto_apartados','lista','cierre'));
GO

INSERT INTO dbo.rv_cms_pagina (slug, titulo, meta_descripcion, editable)
SELECT N'propuesta-1', N'RedVida — Landing narrativa',
       N'Regístrate como donador voluntario de células madre hematopoyéticas en Jalisco.', 1
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cms_pagina x WHERE x.slug = N'propuesta-1' AND x.deletedAt IS NULL);
GO
