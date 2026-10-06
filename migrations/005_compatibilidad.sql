/* =============================================================================
   RedVidaMX · 005 · Búsquedas de compatibilidad y revelación de identidad
   Equivale a sql/05_compatibilidad.sql (+ anonimización del parche 14).
   ============================================================================= */

/* ── rv_busqueda · auditoría de búsquedas de compatibilidad ────────────────────
   Toda búsqueda queda registrada: el HLA de un paciente es dato clínico sensible.
   `usuario_id` es NULL en registros anonimizados por la rutina de retención. */
CREATE TABLE dbo.rv_busqueda (
    id               bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    usuario_id       int           NULL REFERENCES dbo.rv_usuario (id),
    referencia_caso  nvarchar(50)  NULL,          -- folio interno del caso clínico, opcional
    hla_paciente     nvarchar(max) NOT NULL,      -- JSON { "A": ["02:01","11:01"], ... }
    criterio         nvarchar(10)  NOT NULL,
    puntaje_minimo   smallint      NOT NULL DEFAULT 0,
    total_resultados int           NOT NULL DEFAULT 0,
    mejor_grado      smallint      NULL,
    duracion_ms      int           NULL,
    ip               varchar(45)   NULL,
    anonimizada_en   datetimeoffset(3) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_busqueda_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_busqueda_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_busqueda_criterio CHECK (criterio IN ('8/8','10/10','12/12'))
);
GO
CREATE INDEX ix_rv_busqueda_usuario ON dbo.rv_busqueda (usuario_id, createdAt DESC);
CREATE INDEX ix_rv_busqueda_fecha   ON dbo.rv_busqueda (createdAt DESC);
CREATE INDEX ix_rv_busqueda_retencion ON dbo.rv_busqueda (createdAt) WHERE anonimizada_en IS NULL;
GO


/* ── rv_busqueda_resultado · qué donadores se mostraron en cada búsqueda ──────── */
CREATE TABLE dbo.rv_busqueda_resultado (
    id                    bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    busqueda_id           bigint        NOT NULL REFERENCES dbo.rv_busqueda (id) ON DELETE CASCADE,
    codigo_registro       nvarchar(20)  NOT NULL,   -- sin FK: es una foto histórica, no un vínculo vivo
    puntaje               smallint      NOT NULL,
    grado                 nvarchar(10)  NOT NULL,   -- '10/10', '9/10'
    detalle               nvarchar(max) NOT NULL,   -- JSON: match por locus + mismatches
    requiere_confirmacion bit           NOT NULL DEFAULT 0,  -- 1 = baja resolución: coincidencia POTENCIAL
    posicion              smallint      NOT NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_busqueda_resultado_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_busqueda_resultado_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE INDEX ix_rv_busqueda_resultado_busqueda ON dbo.rv_busqueda_resultado (busqueda_id, posicion);
CREATE INDEX ix_rv_busqueda_resultado_codigo   ON dbo.rv_busqueda_resultado (codigo_registro);
GO


/* ── rv_revelacion · resolución de código a identidad · INMUTABLE ──────────────
   Único punto donde un codigo_registro se traduce a una persona real. Requiere
   permiso 'donador:reveal' y justificación escrita (mínimo 20 caracteres). */
CREATE TABLE dbo.rv_revelacion (
    id              bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    usuario_id      int           NOT NULL REFERENCES dbo.rv_usuario (id),
    donador_id      int           NOT NULL REFERENCES dbo.rv_donador (id),
    codigo_registro nvarchar(20)  NOT NULL,
    busqueda_id     bigint        NULL REFERENCES dbo.rv_busqueda (id),
    justificacion   nvarchar(max) NOT NULL,
    referencia_caso nvarchar(50)  NULL,
    ip              varchar(45)   NULL,
    user_agent      nvarchar(500) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_revelacion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_revelacion_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_revelacion_justificacion CHECK (LEN(LTRIM(RTRIM(justificacion))) >= 20)
);
GO
CREATE INDEX ix_rv_revelacion_usuario ON dbo.rv_revelacion (usuario_id, createdAt DESC);
CREATE INDEX ix_rv_revelacion_donador ON dbo.rv_revelacion (donador_id, createdAt DESC);
GO
