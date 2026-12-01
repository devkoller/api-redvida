/* =============================================================================
   RedVidaMX · 024 · Constructor de páginas del sitio (portado de Micrositios SIGMA)
   =============================================================================
   Sustituye al CMS de bloques fijos de la 007 (rv_cms_pagina / rv_cms_bloque /
   rv_cms_version / rv_cms_menu) para el CONTENIDO del sitio. Aquí el equipo
   arma sus páginas con bloques libres (portada, columnas, PDF, galerías,
   acordeones, cifras…), las acomoda en el árbol que ES el menú público y las
   publica con motivo. Viene del CMS de Micrositios de SIGMA Administrativo
   (migraciones 011, 012 y 080 de api-sigma-administrativo), con estos cambios:

   - Un solo sitio (`clave = 'redvida'`). Se conserva `sitio_id` en las tablas
     para no reescribir el código portado y por si algún día hay otro.
   - Sin miembros por sitio: quién edita o publica lo decide el RBAC de RedVida
     (`cms:read`, `cms:write`, `cms:publish`), igual que en el CMS anterior.
   - Sin rol ni login de solo lectura: el sitio público lo sirve el mismo
     redvida-server, pero SOLO a través de las vistas `rv_sitio_v_*`, que ya
     filtran lo publicado. Ninguna ruta pública lee las tablas.
   - Fechas en datetimeoffset(3) con SYSDATETIMEOFFSET(), como el resto de rv_.
   - Los autores apuntan a rv_usuario (FK) y guardan además un snapshot del
     nombre para el historial.

   NO se tocan las tablas rv_cms_*: el aviso de privacidad y el consentimiento
   (documentos con efectos legales) siguen en su módulo, y la landing narrativa
   (`/propuesta-1`) sigue leyendo su snapshot. El contenido de «Inicio» y
   «Preguntas» se pasa al constructor con `pnpm sitio:migrar-cms`.

   Las versiones y la bitácora de publicación son de SOLO INSERCIÓN.
   Sin JSON en SQL (2012): `bloques` es JSON en nvarchar(max) que valida Node
   con @redvida/bloques; las referencias a archivos se materializan en
   rv_sitio_version_archivo para poder derivar qué es público.
   ============================================================================= */

/* ── rv_sitio · configuración del sitio público ─────────────────────────────
   `estado`: 'activo' se ve; 'inactivo' retira todas las páginas sin perder nada. */
CREATE TABLE dbo.rv_sitio (
    id                  int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave               varchar(50)    NOT NULL,
    nombre              nvarchar(200)  NOT NULL,
    nombre_corto        nvarchar(50)   NULL,
    descripcion         nvarchar(500)  NULL,
    dominio             varchar(200)   NULL,
    tema                varchar(30)    NOT NULL CONSTRAINT DF_rv_sitio_tema DEFAULT 'redvida',
    logo_archivo_id     int            NULL,          -- FK a rv_sitio_archivo, abajo (circular)
    contacto_correo     nvarchar(200)  NULL,
    contacto_telefono   nvarchar(100)  NULL,
    contacto_direccion  nvarchar(300)  NULL,
    pie_texto           nvarchar(1000) NULL,
    estado              varchar(20)    NOT NULL CONSTRAINT DF_rv_sitio_estado DEFAULT 'activo',
    creado_por_user_id  int            NULL REFERENCES dbo.rv_usuario (id),
    creado_por          nvarchar(200)  NOT NULL CONSTRAINT DF_rv_sitio_creado_por DEFAULT N'sistema',
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_sitio_estado CHECK (estado IN ('borrador','activo','inactivo')),
    CONSTRAINT ck_rv_sitio_clave CHECK (clave COLLATE Latin1_General_100_BIN2 NOT LIKE '%[^a-z0-9-]%' AND LEN(clave) >= 2)
);
GO

/* ── rv_sitio_archivo · biblioteca (imágenes y documentos) ───────────────────
   Un contenido vive UNA vez por sitio (dedup por sha256) y cualquier página lo
   referencia por id. El binario va en disco (STORAGE_SITIO); aquí, la ruta
   RELATIVA. No hay bandera "público": se deriva en rv_sitio_v_archivo_publico. */
CREATE TABLE dbo.rv_sitio_archivo (
    id                  int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    sitio_id            int            NOT NULL REFERENCES dbo.rv_sitio (id),
    sha256              char(64)       NOT NULL,
    ruta_relativa       nvarchar(400)  NOT NULL,
    nombre_original     nvarchar(260)  NOT NULL,
    nombre_descarga     nvarchar(260)  NOT NULL,
    titulo              nvarchar(300)  NOT NULL,
    descripcion         nvarchar(1000) NULL,
    mime                varchar(150)   NOT NULL,      -- detectado por contenido, no por extensión
    extension           varchar(10)    NOT NULL,
    bytes               bigint         NOT NULL,
    anio                smallint       NULL,
    etiquetas           nvarchar(500)  NULL,
    alt_texto           nvarchar(300)  NULL,          -- obligatorio en imágenes (lo exige el editor)
    ancho               int            NULL,          -- imágenes y primera hoja de los PDF
    alto                int            NULL,
    drive_id_origen     varchar(100)   NULL,          -- se conserva por compatibilidad con el importador
    solo_lectura        bit            NOT NULL CONSTRAINT DF_rv_sitio_archivo_solo_lectura DEFAULT 0,
    subido_por_user_id  int            NULL REFERENCES dbo.rv_usuario (id),
    subido_por          nvarchar(200)  NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_archivo_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_archivo_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_sitio_archivo_extension CHECK (extension IN ('pdf','docx','xlsx','pptx','jpg','png','webp')),
    CONSTRAINT ck_rv_sitio_archivo_bytes CHECK (bytes > 0),
    CONSTRAINT ck_rv_sitio_archivo_sha CHECK (sha256 COLLATE Latin1_General_100_BIN2 NOT LIKE '%[^0-9a-f]%')
);
GO

/* ── rv_sitio_pagina · nodo del árbol; el árbol ES el menú ────────────────────
   La ESTRUCTURA (padre, orden, en_menu, titulo_menu) aplica al instante; el
   CONTENIDO (título y bloques) se versiona y solo se ve al publicar.
   `estado`: 'borrador' (nunca publicada), 'publicada', 'con_cambios'
   (publicada con un borrador más nuevo), 'despublicada'. */
CREATE TABLE dbo.rv_sitio_pagina (
    id                   int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    sitio_id             int            NOT NULL REFERENCES dbo.rv_sitio (id),
    padre_id             int            NULL REFERENCES dbo.rv_sitio_pagina (id),
    slug                 varchar(120)   NOT NULL,
    ruta                 varchar(400)   NOT NULL,
    titulo_menu          nvarchar(150)  NOT NULL,
    orden                int            NOT NULL CONSTRAINT DF_rv_sitio_pagina_orden DEFAULT 0,
    en_menu              bit            NOT NULL CONSTRAINT DF_rv_sitio_pagina_en_menu DEFAULT 1,
    es_inicio            bit            NOT NULL CONSTRAINT DF_rv_sitio_pagina_es_inicio DEFAULT 0,
    version_borrador_id  int            NULL,
    version_publicada_id int            NULL,
    estado               varchar(20)    NOT NULL CONSTRAINT DF_rv_sitio_pagina_estado DEFAULT 'borrador',
    publicada_en         datetimeoffset(3) NULL,
    publicada_por        nvarchar(200)  NULL,
    creada_por_user_id   int            NULL REFERENCES dbo.rv_usuario (id),
    creada_por           nvarchar(200)  NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_pagina_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_pagina_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_sitio_pagina_estado CHECK (estado IN ('borrador','publicada','con_cambios','despublicada')),
    CONSTRAINT ck_rv_sitio_pagina_slug CHECK (slug COLLATE Latin1_General_100_BIN2 NOT LIKE '%[^a-z0-9-]%' AND LEN(slug) >= 1),
    CONSTRAINT ck_rv_sitio_pagina_ruta CHECK (ruta COLLATE Latin1_General_100_BIN2 NOT LIKE '%[^a-z0-9/-]%' AND LEN(ruta) >= 1),
    CONSTRAINT ck_rv_sitio_pagina_padre CHECK (padre_id IS NULL OR padre_id <> id),
    CONSTRAINT ck_rv_sitio_pagina_publicada CHECK (
        (estado IN ('publicada','con_cambios') AND version_publicada_id IS NOT NULL)
        OR estado IN ('borrador','despublicada'))
);
GO

/* ── rv_sitio_version · contenido de una página, SOLO INSERCIÓN ──────────────
   «Guardar» inserta una versión y mueve version_borrador_id; «Restaurar» copia
   una vieja a una NUEVA. Publicar mueve version_publicada_id. */
CREATE TABLE dbo.rv_sitio_version (
    id                int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    pagina_id         int            NOT NULL REFERENCES dbo.rv_sitio_pagina (id),
    numero            int            NOT NULL,
    titulo            nvarchar(300)  NOT NULL,
    descripcion       nvarchar(500)  NULL,
    bloques           nvarchar(max)  NOT NULL,        -- JSON (@redvida/bloques)
    esquema_version   smallint       NOT NULL CONSTRAINT DF_rv_sitio_version_esquema DEFAULT 1,
    origen            varchar(20)    NOT NULL CONSTRAINT DF_rv_sitio_version_origen DEFAULT 'edicion',
    restaurada_de_id  int            NULL REFERENCES dbo.rv_sitio_version (id),
    nota              nvarchar(500)  NULL,
    autor_user_id     int            NULL REFERENCES dbo.rv_usuario (id),
    autor             nvarchar(200)  NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_version_createdAt DEFAULT SYSDATETIMEOFFSET(),
    CONSTRAINT ck_rv_sitio_version_origen CHECK (origen IN ('edicion','restauracion','importacion')),
    CONSTRAINT ck_rv_sitio_version_numero CHECK (numero >= 1)
);
GO

/* ── rv_sitio_version_archivo · qué archivos usa cada versión (solo inserción) */
CREATE TABLE dbo.rv_sitio_version_archivo (
    version_id  int NOT NULL REFERENCES dbo.rv_sitio_version (id),
    archivo_id  int NOT NULL REFERENCES dbo.rv_sitio_archivo (id),
    CONSTRAINT pk_rv_sitio_version_archivo PRIMARY KEY (version_id, archivo_id)
);
GO

/* ── rv_sitio_publicacion · bitácora de publicar/despublicar (solo inserción) */
CREATE TABLE dbo.rv_sitio_publicacion (
    id          bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    sitio_id    int            NOT NULL REFERENCES dbo.rv_sitio (id),
    pagina_id   int            NOT NULL REFERENCES dbo.rv_sitio_pagina (id),
    version_id  int            NULL REFERENCES dbo.rv_sitio_version (id),
    accion      varchar(20)    NOT NULL,
    motivo      nvarchar(500)  NOT NULL,
    user_id     int            NULL REFERENCES dbo.rv_usuario (id),
    usuario     nvarchar(200)  NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_publicacion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    CONSTRAINT ck_rv_sitio_publicacion_accion CHECK (accion IN ('publicar','despublicar')),
    CONSTRAINT ck_rv_sitio_publicacion_version CHECK (
        (accion = 'publicar' AND version_id IS NOT NULL) OR accion = 'despublicar')
);
GO

/* ── rv_sitio_redireccion · rutas viejas que deben seguir funcionando ───────
   'renombre': las deja el service al cambiar el slug o mover una página;
   'manual': las da de alta un administrador; 'cms_anterior': rutas del CMS de
   la 007 (p. ej. `preguntas`) al migrar su contenido. */
CREATE TABLE dbo.rv_sitio_redireccion (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    sitio_id     int            NOT NULL REFERENCES dbo.rv_sitio (id),
    ruta_origen  nvarchar(400)  NOT NULL,
    pagina_id    int            NOT NULL REFERENCES dbo.rv_sitio_pagina (id),
    origen       varchar(20)    NOT NULL,
    creada_por   nvarchar(200)  NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_redireccion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_sitio_redireccion_origen CHECK (origen IN ('google_sites','renombre','manual','cms_anterior'))
);
GO

/* ── FKs circulares ──────────────────────────────────────────────────────── */
ALTER TABLE dbo.rv_sitio ADD CONSTRAINT fk_rv_sitio_logo
    FOREIGN KEY (logo_archivo_id) REFERENCES dbo.rv_sitio_archivo (id);
ALTER TABLE dbo.rv_sitio_pagina ADD CONSTRAINT fk_rv_sitio_pagina_version_borrador
    FOREIGN KEY (version_borrador_id) REFERENCES dbo.rv_sitio_version (id);
ALTER TABLE dbo.rv_sitio_pagina ADD CONSTRAINT fk_rv_sitio_pagina_version_publicada
    FOREIGN KEY (version_publicada_id) REFERENCES dbo.rv_sitio_version (id);
GO

/* ── Índices (lote aparte del CREATE TABLE) ──────────────────────────────── */
CREATE UNIQUE INDEX ux_rv_sitio_clave ON dbo.rv_sitio (clave) WHERE deletedAt IS NULL;
CREATE UNIQUE INDEX ux_rv_sitio_archivo_sha ON dbo.rv_sitio_archivo (sitio_id, sha256) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_sitio_archivo_drive ON dbo.rv_sitio_archivo (sitio_id, drive_id_origen) WHERE drive_id_origen IS NOT NULL AND deletedAt IS NULL;
CREATE UNIQUE INDEX ux_rv_sitio_pagina_ruta ON dbo.rv_sitio_pagina (sitio_id, ruta) WHERE deletedAt IS NULL;
CREATE UNIQUE INDEX ux_rv_sitio_pagina_inicio ON dbo.rv_sitio_pagina (sitio_id) WHERE es_inicio = 1 AND deletedAt IS NULL;
CREATE INDEX ix_rv_sitio_pagina_padre ON dbo.rv_sitio_pagina (sitio_id, padre_id, orden) WHERE deletedAt IS NULL;
CREATE UNIQUE INDEX ux_rv_sitio_version_numero ON dbo.rv_sitio_version (pagina_id, numero);
CREATE INDEX ix_rv_sitio_version_archivo_archivo ON dbo.rv_sitio_version_archivo (archivo_id);
CREATE INDEX ix_rv_sitio_publicacion_pagina ON dbo.rv_sitio_publicacion (pagina_id, createdAt);
CREATE UNIQUE INDEX ux_rv_sitio_redireccion_origen ON dbo.rv_sitio_redireccion (sitio_id, ruta_origen) WHERE deletedAt IS NULL;
GO

/* ── Vistas públicas: lo único que leen las rutas sin sesión ─────────────────
   Mismo contrato que las MIC_v_ de SIGMA (012 + 080). Cada CREATE VIEW va solo
   en su lote. */
CREATE VIEW dbo.rv_sitio_v_publico AS
SELECT
    s.id                  AS sitio_id,
    s.clave,
    s.nombre,
    s.nombre_corto,
    s.descripcion,
    s.dominio,
    s.tema,
    s.contacto_correo,
    s.contacto_telefono,
    s.contacto_direccion,
    s.pie_texto,
    a.id                  AS logo_archivo_id,
    a.sha256              AS logo_sha256,
    a.extension           AS logo_extension,
    a.alt_texto           AS logo_alt,
    s.updatedAt           AS actualizado_en
FROM dbo.rv_sitio s
LEFT JOIN dbo.rv_sitio_archivo a
       ON a.id = s.logo_archivo_id
      AND a.sitio_id = s.id
      AND a.deletedAt IS NULL
WHERE s.estado = 'activo'
  AND s.deletedAt IS NULL;
GO

/* Una página es pública solo si ella Y todos sus ancestros están publicados. */
CREATE VIEW dbo.rv_sitio_v_pagina_publicada AS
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

/* Derivado: lo usa una página publicada, o es el logo de un sitio activo. */
CREATE VIEW dbo.rv_sitio_v_archivo_publico AS
SELECT
    a.sitio_id,
    a.id                  AS archivo_id,
    a.sha256,
    a.ruta_relativa,
    a.extension,
    a.mime,
    a.bytes,
    a.nombre_descarga,
    a.titulo,
    a.descripcion,
    a.anio,
    a.alt_texto,
    a.ancho,
    a.alto,
    a.solo_lectura
FROM dbo.rv_sitio_archivo a
WHERE a.deletedAt IS NULL
  AND (
    EXISTS (
        SELECT 1
        FROM dbo.rv_sitio_v_pagina_publicada pp
        INNER JOIN dbo.rv_sitio_version_archivo va ON va.version_id = pp.version_id
        WHERE va.archivo_id = a.id
          AND pp.sitio_id = a.sitio_id
    )
    OR EXISTS (
        SELECT 1
        FROM dbo.rv_sitio s
        WHERE s.logo_archivo_id = a.id
          AND s.id = a.sitio_id
          AND s.estado = 'activo'
          AND s.deletedAt IS NULL
    )
  );
GO

CREATE VIEW dbo.rv_sitio_v_redireccion AS
SELECT
    r.sitio_id,
    r.ruta_origen,
    pp.ruta               AS ruta_destino
FROM dbo.rv_sitio_redireccion r
INNER JOIN dbo.rv_sitio_v_pagina_publicada pp
        ON pp.pagina_id = r.pagina_id
       AND pp.sitio_id = r.sitio_id
WHERE r.deletedAt IS NULL;
GO

/* ── El sitio de RedVida ─────────────────────────────────────────────────────
   Se siembra activo y vacío: mientras no haya una página de inicio publicada,
   la portada muestra el contenido de respaldo del bundle. El contacto se toma
   de la configuración del CMS anterior si existe. */
INSERT INTO dbo.rv_sitio (clave, nombre, nombre_corto, descripcion, contacto_correo,
                          contacto_telefono, contacto_direccion, estado, creado_por)
SELECT 'redvida',
       COALESCE(NULLIF((SELECT TOP 1 c.valor FROM dbo.rv_cms_config c WHERE c.clave = N'sitio.nombre' AND c.deletedAt IS NULL), N''), N'RedVida'),
       N'RedVida',
       COALESCE(NULLIF((SELECT TOP 1 c.valor FROM dbo.rv_cms_config c WHERE c.clave = N'sitio.descripcion' AND c.deletedAt IS NULL), N''),
                N'Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas de Jalisco.'),
       NULLIF((SELECT TOP 1 c.valor FROM dbo.rv_cms_config c WHERE c.clave = N'contacto.email' AND c.deletedAt IS NULL), N''),
       NULLIF((SELECT TOP 1 c.valor FROM dbo.rv_cms_config c WHERE c.clave = N'contacto.telefono' AND c.deletedAt IS NULL), N''),
       NULLIF((SELECT TOP 1 c.valor FROM dbo.rv_cms_config c WHERE c.clave = N'contacto.direccion' AND c.deletedAt IS NULL), N''),
       'activo', N'migración 024'
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_sitio x WHERE x.clave = 'redvida' AND x.deletedAt IS NULL);
GO
