/* =============================================================================
   RedVidaMX · 028 · Publicaciones del equipo (artículos, capítulos, ponencias…)
   =============================================================================
   Un catálogo de enlaces a publicaciones en revistas, libros o sitios externos.
   No es una página con versiones: cada registro se edita y se muestra u oculta
   (`visible`) al instante desde el panel (pestaña «Publicaciones»).

   Cada publicación puede ligarse a integrantes del equipo a través de su PÁGINA
   de perfil (p. ej. /quienes-somos/persona-1): así el perfil lista sus
   publicaciones y cada publicación enlaza a los perfiles de quienes la firman.

   El sitio público solo lee las vistas: publicaciones visibles y, de los
   autores, solo los perfiles publicados.
   ============================================================================= */

CREATE TABLE dbo.rv_sitio_articulo (
    id              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    sitio_id        int             NOT NULL REFERENCES dbo.rv_sitio (id),
    titulo          nvarchar(500)   NOT NULL,
    autores         nvarchar(1000)  NULL,        -- como en la cita: «García L, Pérez M, …»
    medio           nvarchar(300)   NULL,        -- revista, editorial, congreso o sitio web
    anio            smallint        NULL,
    tipo            varchar(30)     NOT NULL CONSTRAINT DF_rv_sitio_articulo_tipo DEFAULT 'articulo',
    url             nvarchar(2000)  NOT NULL,
    doi             varchar(200)    NULL,
    resumen         nvarchar(1000)  NULL,
    visible         bit             NOT NULL CONSTRAINT DF_rv_sitio_articulo_visible DEFAULT 0,
    creado_por_user_id int          NULL REFERENCES dbo.rv_usuario (id),
    creado_por      nvarchar(200)   NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_articulo_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_sitio_articulo_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_sitio_articulo_tipo CHECK (tipo IN ('articulo','capitulo','libro','ponencia','tesis','divulgacion','otro')),
    CONSTRAINT ck_rv_sitio_articulo_anio CHECK (anio IS NULL OR anio BETWEEN 1900 AND 2200),
    CONSTRAINT ck_rv_sitio_articulo_url CHECK (url LIKE 'http://%' OR url LIKE 'https://%')
);
GO

/* Integrantes del equipo que firman la publicación, por su página de perfil. */
CREATE TABLE dbo.rv_sitio_articulo_autor (
    articulo_id  int NOT NULL REFERENCES dbo.rv_sitio_articulo (id),
    pagina_id    int NOT NULL REFERENCES dbo.rv_sitio_pagina (id),
    orden        int NOT NULL CONSTRAINT DF_rv_sitio_articulo_autor_orden DEFAULT 0,
    CONSTRAINT pk_rv_sitio_articulo_autor PRIMARY KEY (articulo_id, pagina_id)
);
GO

CREATE INDEX ix_rv_sitio_articulo_sitio ON dbo.rv_sitio_articulo (sitio_id, anio) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_sitio_articulo_autor_pagina ON dbo.rv_sitio_articulo_autor (pagina_id);
GO

CREATE VIEW dbo.rv_sitio_v_articulo AS
SELECT a.sitio_id, a.id AS articulo_id, a.titulo, a.autores, a.medio, a.anio, a.tipo, a.url, a.doi, a.resumen
FROM dbo.rv_sitio_articulo a
WHERE a.deletedAt IS NULL AND a.visible = 1;
GO

/* Solo autores con perfil publicado: un perfil en borrador no se enlaza desde internet. */
CREATE VIEW dbo.rv_sitio_v_articulo_autor AS
SELECT aa.articulo_id, aa.pagina_id, aa.orden
FROM dbo.rv_sitio_articulo_autor aa
INNER JOIN dbo.rv_sitio_v_articulo a ON a.articulo_id = aa.articulo_id
INNER JOIN dbo.rv_sitio_v_pagina_publicada p ON p.pagina_id = aa.pagina_id;
GO
