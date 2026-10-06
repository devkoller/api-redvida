/* =============================================================================
   RedVidaMX · 004 · Muestras, lotes de tipificación y perfil HLA
   Equivale a sql/04_hla_muestras.sql.

   Acciones referenciales: las FK con ON DELETE SET NULL de PostgreSQL pasan a
   NO ACTION cuando SQL Server las rechaza por "múltiples rutas de cascada"
   (rv_usuario -> lote -> muestra -> perfil HLA, etc.). No cambia el
   comportamiento real: todo el borrado de esta base es LÓGICO (deletedAt).
   ============================================================================= */

/* ── rv_lote_tipificacion · carga por lotes desde laboratorio ──────────────── */
CREATE TABLE dbo.rv_lote_tipificacion (
    id              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    nombre_archivo  nvarchar(255) NOT NULL,
    formato         nvarchar(10)  NOT NULL,
    hash_archivo    nvarchar(64)  NOT NULL,      -- idempotencia: evita reprocesar el mismo lote
    laboratorio     nvarchar(150) NULL,
    total_registros int           NOT NULL DEFAULT 0,
    procesados      int           NOT NULL DEFAULT 0,
    errores         int           NOT NULL DEFAULT 0,
    estatus         nvarchar(15)  NOT NULL DEFAULT 'pendiente',
    log             nvarchar(max) NOT NULL DEFAULT '[]',   -- JSON
    usuario_id      int           NULL REFERENCES dbo.rv_usuario (id),
    procesado_en    datetimeoffset(3) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_lote_tipificacion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_lote_tipificacion_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_lote_formato CHECK (formato IN ('HML','CSV','XLSX')),
    CONSTRAINT ck_rv_lote_estatus CHECK (estatus IN ('pendiente','validando','procesando','completado','fallido'))
);
GO
CREATE UNIQUE INDEX ux_rv_lote_hash ON dbo.rv_lote_tipificacion (hash_archivo) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_lote_estatus ON dbo.rv_lote_tipificacion (estatus, createdAt DESC);
GO


/* ── rv_muestra · trazabilidad de la muestra biológica (NOM-253) ───────────────
   Cierra la cadena de custodia: donador -> muestra -> laboratorio -> perfil HLA.
   La FK de clues_toma apunta a rv_cat_clues(clues), no a su id: la CLUES literal
   hace el dato autodescriptivo en exportaciones sectoriales (NOM-024). */
CREATE TABLE dbo.rv_muestra (
    id                  int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    donador_id          int           NOT NULL REFERENCES dbo.rv_donador (id),
    folio_muestra       nvarchar(30)  NOT NULL,      -- etiqueta física
    tipo_muestra        nvarchar(25)  NOT NULL,
    clues_toma          nvarchar(11)  NULL REFERENCES dbo.rv_cat_clues (clues),
    fecha_toma          datetimeoffset(3) NOT NULL,
    responsable_toma    nvarchar(150) NULL,
    laboratorio_destino nvarchar(150) NULL,
    fecha_envio         datetimeoffset(3) NULL,
    fecha_recepcion     datetimeoffset(3) NULL,
    estatus             nvarchar(15)  NOT NULL DEFAULT 'tomada',
    motivo_rechazo      nvarchar(255) NULL,
    lote_id             int           NULL REFERENCES dbo.rv_lote_tipificacion (id),
    registrado_por      int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_muestra_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_muestra_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_muestra_tipo CHECK (tipo_muestra IN ('hisopo_bucal','sangre_periferica')),
    CONSTRAINT ck_rv_muestra_estatus CHECK (estatus IN ('tomada','enviada','recibida','procesada','rechazada')),
    CONSTRAINT ck_rv_muestra_rechazo CHECK (
        (estatus = 'rechazada' AND motivo_rechazo IS NOT NULL) OR estatus <> 'rechazada'),
    CONSTRAINT ck_rv_muestra_fechas CHECK (
        (fecha_envio IS NULL OR fecha_envio >= fecha_toma) AND
        (fecha_recepcion IS NULL OR fecha_envio IS NULL OR fecha_recepcion >= fecha_envio))
);
GO
CREATE UNIQUE INDEX ux_rv_muestra_folio ON dbo.rv_muestra (folio_muestra) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_muestra_donador ON dbo.rv_muestra (donador_id) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_muestra_estatus ON dbo.rv_muestra (estatus)    WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_muestra_lote    ON dbo.rv_muestra (lote_id);
GO


/* ── rv_donador_hla · perfil inmunogenético (seudonimizado) ────────────────────
   Se vincula por `codigo_registro`, NUNCA por datos personales. El motor de
   compatibilidad consulta EXCLUSIVAMENTE esta tabla y devuelve códigos. */
CREATE TABLE dbo.rv_donador_hla (
    id                 bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    codigo_registro    nvarchar(20)  NOT NULL REFERENCES dbo.rv_donador (codigo_registro),
    locus              nvarchar(10)  NOT NULL,

    alelo_1_grupo      nvarchar(6)   NOT NULL,
    alelo_1_proteina   nvarchar(6)   NULL,
    alelo_2_grupo      nvarchar(6)   NOT NULL,
    alelo_2_proteina   nvarchar(6)   NULL,

    alelo_1_raw        nvarchar(50)  NOT NULL,   -- 'A*02:01:01:01'
    alelo_2_raw        nvarchar(50)  NOT NULL,
    gl_string          nvarchar(max) NULL,       -- ambigüedad original, sin pérdida

    resolucion         nvarchar(10)  NOT NULL,
    metodo             nvarchar(10)  NOT NULL,
    laboratorio        nvarchar(150) NULL,
    lote_id            int           NULL REFERENCES dbo.rv_lote_tipificacion (id),
    muestra_id         int           NULL REFERENCES dbo.rv_muestra (id),
    fecha_tipificacion date          NOT NULL,

    /* Disponibilidad para búsquedas. FALSE al revocar el consentimiento o bloquear el dato. */
    disponible         bit           NOT NULL DEFAULT 1,

    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_hla_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_hla_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,

    CONSTRAINT ck_rv_hla_locus      CHECK (locus IN ('A','B','C','DRB1','DQB1','DPB1','DRB3','DRB4','DRB5','DQA1','DPA1')),
    CONSTRAINT ck_rv_hla_resolucion CHECK (resolucion IN ('baja','alta','alelica')),
    CONSTRAINT ck_rv_hla_metodo     CHECK (metodo IN ('NGS','SSO','SSP','SBT','OTRO')),
    /* Coherencia: si la resolución es alta o alélica, el campo 2 es obligatorio */
    CONSTRAINT ck_rv_hla_proteina   CHECK (
        resolucion = 'baja' OR (alelo_1_proteina IS NOT NULL AND alelo_2_proteina IS NOT NULL))
);
GO

/* Un solo registro vigente por donador y locus */
CREATE UNIQUE INDEX ux_rv_donador_hla_locus ON dbo.rv_donador_hla (codigo_registro, locus) WHERE deletedAt IS NULL;

/* Índices críticos del motor de compatibilidad: filtrados sobre filas vigentes y
   disponibles, que son las únicas que el motor puede devolver. */
CREATE INDEX ix_rv_hla_match_a1 ON dbo.rv_donador_hla (locus, alelo_1_grupo, alelo_1_proteina)
    WHERE deletedAt IS NULL AND disponible = 1;
CREATE INDEX ix_rv_hla_match_a2 ON dbo.rv_donador_hla (locus, alelo_2_grupo, alelo_2_proteina)
    WHERE deletedAt IS NULL AND disponible = 1;
CREATE INDEX ix_rv_hla_codigo ON dbo.rv_donador_hla (codigo_registro)
    WHERE deletedAt IS NULL AND disponible = 1;
CREATE INDEX ix_rv_hla_lote ON dbo.rv_donador_hla (lote_id);
GO
