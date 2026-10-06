/* =============================================================================
   RedVidaMX · 001 · Catálogos
   Base: Hcg_Cgi (SQL Server 2012) · esquema dbo · prefijo rv_
   Equivale a sql/01_catalogos.sql (PostgreSQL). Ver migrations/README.md para
   las decisiones de traducción (fechas, JSON, borrado en cascada, etc.).

   Todos los catálogos comparten la misma forma: id, clave (código estable de
   negocio), nombre, orden, activo + timestamps de Sequelize. `clave` existe
   para que el código no dependa de ids autoincrementales.

   Los índices únicos son FILTRADOS (deletedAt IS NULL): con borrado lógico un
   UNIQUE normal impediría reutilizar un valor de una fila dada de baja. No
   declarar `unique: true` en los modelos de Sequelize.
   ============================================================================= */

CREATE TABLE dbo.rv_cat_sexo (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(30)  NOT NULL,
    nombre       nvarchar(100) NOT NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_sexo_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_sexo_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_sexo_clave ON dbo.rv_cat_sexo (clave) WHERE deletedAt IS NULL;
GO

CREATE TABLE dbo.rv_cat_estado_civil (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(30)  NOT NULL,
    nombre       nvarchar(100) NOT NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_estado_civil_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_estado_civil_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_estado_civil_clave ON dbo.rv_cat_estado_civil (clave) WHERE deletedAt IS NULL;
GO

CREATE TABLE dbo.rv_cat_escolaridad (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(30)  NOT NULL,
    nombre       nvarchar(100) NOT NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_escolaridad_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_escolaridad_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_escolaridad_clave ON dbo.rv_cat_escolaridad (clave) WHERE deletedAt IS NULL;
GO

CREATE TABLE dbo.rv_cat_ocupacion (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(30)  NOT NULL,
    nombre       nvarchar(150) NOT NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_ocupacion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_ocupacion_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_ocupacion_clave ON dbo.rv_cat_ocupacion (clave) WHERE deletedAt IS NULL;
GO


/* ── Geografía ─────────────────────────────────────────────────────────────── */
CREATE TABLE dbo.rv_cat_pais (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(3)   NOT NULL,          -- ISO 3166-1 alfa-3
    nombre       nvarchar(100) NOT NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_pais_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_pais_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_pais_clave ON dbo.rv_cat_pais (clave) WHERE deletedAt IS NULL;
GO

CREATE TABLE dbo.rv_cat_estado (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    pais_id      int           NOT NULL REFERENCES dbo.rv_cat_pais (id),
    clave        nvarchar(10)  NOT NULL,          -- clave INEGI para México
    nombre       nvarchar(100) NOT NULL,
    abreviatura  nvarchar(10)  NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_estado_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_estado_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_estado_clave ON dbo.rv_cat_estado (pais_id, clave) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_cat_estado_pais ON dbo.rv_cat_estado (pais_id);
GO

CREATE TABLE dbo.rv_cat_municipio (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    estado_id    int           NOT NULL REFERENCES dbo.rv_cat_estado (id),
    clave        nvarchar(10)  NOT NULL,          -- clave INEGI
    nombre       nvarchar(150) NOT NULL,
    orden        int           NOT NULL DEFAULT 0,
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_municipio_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_municipio_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_cat_municipio_clave ON dbo.rv_cat_municipio (estado_id, clave) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_cat_municipio_estado ON dbo.rv_cat_municipio (estado_id);
GO


/* ── CLUES · Establecimientos de salud ─────────────────────────────────────────
   Clave Única de Establecimientos de Salud (11 caracteres). Alineación con
   NOM-024: identificar establecimientos con la clave sectorial.
   El UNIQUE de `clues` es TOTAL (no filtrado): rv_muestra declara una FK contra
   esta columna y una CLUES es un identificador nacional que nunca se reutiliza. */
CREATE TABLE dbo.rv_cat_clues (
    id             int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clues          nvarchar(11)  NOT NULL,
    nombre         nvarchar(255) NOT NULL,
    institucion    nvarchar(100) NULL,
    estado_id      int           NULL REFERENCES dbo.rv_cat_estado (id),
    municipio_id   int           NULL REFERENCES dbo.rv_cat_municipio (id),
    es_centro_toma bit           NOT NULL DEFAULT 0,   -- habilitado para toma de muestra
    activo         bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_clues_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_clues_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ux_rv_cat_clues UNIQUE (clues),
    /* La collation del servidor es CI: sin BIN2 el rango [A-Z] aceptaría minúsculas. */
    CONSTRAINT ck_rv_cat_clues_formato CHECK (
        clues COLLATE Latin1_General_100_BIN2 LIKE
        '[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]')
);
GO
CREATE INDEX ix_rv_cat_clues_centro_toma ON dbo.rv_cat_clues (es_centro_toma)
    WHERE es_centro_toma = 1 AND deletedAt IS NULL;
GO


/* ── Loci HLA ──────────────────────────────────────────────────────────────── */
CREATE TABLE dbo.rv_cat_locus_hla (
    id              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave           nvarchar(10) NOT NULL,        -- A, B, C, DRB1, DQB1, DPB1
    nombre          nvarchar(50) NOT NULL,
    clase           smallint     NOT NULL,        -- 1 = clase I, 2 = clase II
    requerido_8_8   bit          NOT NULL DEFAULT 0,
    requerido_10_10 bit          NOT NULL DEFAULT 0,
    requerido_12_12 bit          NOT NULL DEFAULT 0,
    orden           int          NOT NULL DEFAULT 0,
    activo          bit          NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_locus_hla_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_locus_hla_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_cat_locus_clase CHECK (clase IN (1, 2))
);
GO
CREATE UNIQUE INDEX ux_rv_cat_locus_hla_clave ON dbo.rv_cat_locus_hla (clave) WHERE deletedAt IS NULL;
GO


/* ── Alelos de referencia (IMGT/HLA) ───────────────────────────────────────────
   Tabla local de alelos válidos, sembrada desde IMGT/HLA. La usa el parser HLA
   para rechazar alelos inexistentes y el autocompletado del buscador.
   NOTA: en SQL Server un índice UNIQUE trata los NULL como iguales, así que
   (locus, grupo, proteina) sin COALESCE ya equivale al índice de PostgreSQL. */
CREATE TABLE dbo.rv_alelo_referencia (
    id              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    locus           nvarchar(10) NOT NULL,
    grupo           nvarchar(6)  NOT NULL,        -- campo 1: '02'
    proteina        nvarchar(6)  NULL,            -- campo 2: '01' (NULL = baja resolución)
    nombre_completo nvarchar(50) NOT NULL,        -- 'A*02:01'
    version_imgt    nvarchar(20) NULL,            -- release de IMGT/HLA de origen
    activo          bit          NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_alelo_referencia_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_alelo_referencia_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_alelo_referencia ON dbo.rv_alelo_referencia (locus, grupo, proteina) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_alelo_referencia_busqueda ON dbo.rv_alelo_referencia (locus, nombre_completo) WHERE deletedAt IS NULL;
GO


/* ── Motivos de inelegibilidad ─────────────────────────────────────────────── */
CREATE TABLE dbo.rv_cat_motivo_inelegibilidad (
    id             int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave          nvarchar(50)  NOT NULL,        -- 'cancer_hematologico'
    descripcion    nvarchar(255) NOT NULL,
    tipo           nvarchar(20)  NOT NULL,        -- permanente | temporal
    periodo_dias   int           NULL,            -- solo si tipo = temporal
    requiere_fecha bit           NOT NULL DEFAULT 0,
    orden          int           NOT NULL DEFAULT 0,
    activo         bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_motivo_inelegibilidad_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_motivo_inelegibilidad_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_motivo_tipo CHECK (tipo IN ('permanente', 'temporal')),
    CONSTRAINT ck_rv_motivo_periodo CHECK (
        (tipo = 'temporal'   AND periodo_dias IS NOT NULL AND periodo_dias > 0) OR
        (tipo = 'permanente' AND periodo_dias IS NULL)
    )
);
GO
CREATE UNIQUE INDEX ux_rv_cat_motivo_clave ON dbo.rv_cat_motivo_inelegibilidad (clave) WHERE deletedAt IS NULL;
GO
