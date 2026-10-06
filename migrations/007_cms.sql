/* =============================================================================
   RedVidaMX · 007 · CMS — sitio autoadministrable
   Equivale a sql/07_cms.sql.

   Bloques tipados en edición + publicación por snapshot. El sitio público NUNCA
   lee rv_cms_bloque: lee el snapshot de rv_cms_version apuntado por
   rv_cms_pagina.version_publicada_id.
   El slug ya no se valida con expresión regular (SQL Server no la tiene): se
   traduce a patrones LIKE con collation binaria.
   ============================================================================= */

/* ── rv_cms_media · biblioteca de imágenes ─────────────────────────────────── */
CREATE TABLE dbo.rv_cms_media (
    id              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    nombre_archivo  nvarchar(255) NOT NULL,
    nombre_original nvarchar(255) NULL,
    ruta            nvarchar(500) NOT NULL,
    mime_type       nvarchar(50)  NOT NULL,
    tamano_bytes    bigint        NOT NULL,
    ancho           int           NULL,
    alto            int           NULL,
    hash_archivo    nvarchar(64)  NOT NULL,
    texto_alt       nvarchar(255) NOT NULL,       -- OBLIGATORIO: requisito WCAG
    derivados       nvarchar(max) NOT NULL DEFAULT '{}',   -- JSON { "thumb": "...", "medium": "..." }
    subido_por      int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_media_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_media_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_media_mime CHECK (mime_type IN (
        'image/jpeg','image/png','image/webp','image/svg+xml','image/avif')),
    CONSTRAINT ck_rv_media_alt  CHECK (LEN(LTRIM(RTRIM(texto_alt))) >= 3),
    CONSTRAINT ck_rv_media_tamano CHECK (tamano_bytes > 0)
);
GO
CREATE UNIQUE INDEX ux_rv_cms_media_hash ON dbo.rv_cms_media (hash_archivo) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_cms_media_creado ON dbo.rv_cms_media (createdAt DESC) WHERE deletedAt IS NULL;
GO


/* ── rv_cms_pagina ─────────────────────────────────────────────────────────── */
CREATE TABLE dbo.rv_cms_pagina (
    id                    int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    slug                  nvarchar(100) NOT NULL,
    titulo                nvarchar(200) NOT NULL,
    meta_descripcion      nvarchar(300) NULL,
    og_imagen_id          int           NULL REFERENCES dbo.rv_cms_media (id),
    version_publicada_id  int           NULL,     -- FK diferida: rv_cms_version aún no existe
    editable              bit           NOT NULL DEFAULT 1,   -- 0 en páginas del sistema con efectos legales
    activo                bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_pagina_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_pagina_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    /* Equivale a ^[a-z0-9]+(-[a-z0-9]+)*$ */
    CONSTRAINT ck_rv_cms_pagina_slug CHECK (
        LEN(slug) > 0
        AND slug COLLATE Latin1_General_100_BIN2 NOT LIKE '%[^a-z0-9-]%'
        AND slug NOT LIKE '-%' AND slug NOT LIKE '%-' AND slug NOT LIKE '%--%')
);
GO
CREATE UNIQUE INDEX ux_rv_cms_pagina_slug ON dbo.rv_cms_pagina (slug) WHERE deletedAt IS NULL;
GO


/* ── rv_cms_version · snapshots publicados (contenido INMUTABLE) ───────────── */
CREATE TABLE dbo.rv_cms_version (
    id                int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    pagina_id         int           NOT NULL REFERENCES dbo.rv_cms_pagina (id) ON DELETE CASCADE,
    numero_version    int           NOT NULL,
    contenido_json    nvarchar(max) NOT NULL,     -- snapshot completo de los bloques
    estado            nvarchar(15)  NOT NULL DEFAULT 'publicado',
    comentario        nvarchar(255) NULL,
    publicado_por     int           NULL REFERENCES dbo.rv_usuario (id),
    fecha_publicacion datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_version_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_version_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_cms_version_estado CHECK (estado IN ('publicado','archivado'))
);
GO
CREATE UNIQUE INDEX ux_rv_cms_version ON dbo.rv_cms_version (pagina_id, numero_version);
CREATE INDEX ix_rv_cms_version_pagina ON dbo.rv_cms_version (pagina_id, fecha_publicacion DESC);
GO

/* FK diferida de página -> versión publicada (circular con rv_cms_version).
   Sin ON DELETE SET NULL: crearía una ruta de cascada doble desde rv_cms_pagina. */
ALTER TABLE dbo.rv_cms_pagina
    ADD CONSTRAINT fk_rv_cms_pagina_version
    FOREIGN KEY (version_publicada_id) REFERENCES dbo.rv_cms_version (id);
GO


/* ── rv_cms_bloque · contenido en edición (borrador) ───────────────────────────
   `contenido` se valida con el mismo esquema zod en backend y en el formulario. */
CREATE TABLE dbo.rv_cms_bloque (
    id              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    pagina_id       int           NOT NULL REFERENCES dbo.rv_cms_pagina (id) ON DELETE CASCADE,
    tipo            nvarchar(30)  NOT NULL,
    orden           int           NOT NULL DEFAULT 0,
    contenido       nvarchar(max) NOT NULL DEFAULT '{}',   -- JSON
    visible         bit           NOT NULL DEFAULT 1,
    actualizado_por int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_bloque_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_bloque_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_cms_bloque_tipo CHECK (tipo IN (
        'hero','texto','texto_imagen','estadisticas','timeline',
        'tarjetas','testimonios','faq','cta','galeria','html'))
);
GO
CREATE INDEX ix_rv_cms_bloque_pagina ON dbo.rv_cms_bloque (pagina_id, orden) WHERE deletedAt IS NULL;
GO


/* ── rv_cms_menu · navegación ──────────────────────────────────────────────────
   `padre_id` sin ON DELETE CASCADE: SQL Server no admite acciones referenciales en
   una FK autorreferenciada. Los menús se dan de baja de forma lógica. */
CREATE TABLE dbo.rv_cms_menu (
    id                  int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    ubicacion           nvarchar(20)  NOT NULL,
    etiqueta            nvarchar(100) NOT NULL,
    url                 nvarchar(255) NOT NULL,
    orden               int           NOT NULL DEFAULT 0,
    padre_id            int           NULL REFERENCES dbo.rv_cms_menu (id),
    visible             bit           NOT NULL DEFAULT 1,
    abrir_nueva_pestana bit           NOT NULL DEFAULT 0,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_menu_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_menu_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_cms_menu_ubicacion CHECK (ubicacion IN ('header','footer','legal'))
);
GO
CREATE INDEX ix_rv_cms_menu_ubicacion ON dbo.rv_cms_menu (ubicacion, orden) WHERE deletedAt IS NULL;
GO


/* ── rv_cms_config · ajustes globales clave-valor ──────────────────────────── */
CREATE TABLE dbo.rv_cms_config (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(100) NOT NULL,
    valor        nvarchar(max) NULL,
    tipo         nvarchar(15)  NOT NULL DEFAULT 'texto',
    grupo        nvarchar(50)  NOT NULL DEFAULT 'general',
    descripcion  nvarchar(255) NULL,
    editable     bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_config_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cms_config_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_cms_config_tipo CHECK (tipo IN ('texto','numero','booleano','json','imagen','url'))
);
GO
CREATE UNIQUE INDEX ux_rv_cms_config_clave ON dbo.rv_cms_config (clave) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_cms_config_grupo ON dbo.rv_cms_config (grupo) WHERE deletedAt IS NULL;
GO
