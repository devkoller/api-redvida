/* =============================================================================
   RedVidaMX · 003 · Donadores, OTP, elegibilidad y consentimiento
   Equivale a sql/03_donadores.sql + los parches 11 (campos clínicos), 15/16
   (cifrado en reposo) y 17 (disposición a donar), ya en su estado final.
   ============================================================================= */

/* ── Aviso de privacidad (versionado) ──────────────────────────────────────────
   Va aquí porque rv_donador lo referencia: hay que poder probar qué aviso
   estaba vigente cuando cada persona entregó sus datos.
   "Un solo aviso vigente" lo garantiza el trigger tg_rv_aviso_vigencia (009):
   SQL Server no tiene triggers BEFORE, así que en vez de un índice único
   parcial se cierra el aviso anterior DESPUÉS de insertar el nuevo. */
CREATE TABLE dbo.rv_aviso_privacidad (
    id             int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    version        nvarchar(20)  NOT NULL,      -- 'v1', 'v2'...
    contenido      nvarchar(max) NOT NULL,
    hash_contenido nvarchar(64)  NOT NULL,      -- SHA-256 del texto exacto
    vigente_desde  datetimeoffset(3) NOT NULL,
    vigente_hasta  datetimeoffset(3) NULL,
    activo         bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_aviso_privacidad_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_aviso_privacidad_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_aviso_privacidad_version ON dbo.rv_aviso_privacidad (version) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_aviso_privacidad_vigente ON dbo.rv_aviso_privacidad (activo) WHERE vigente_hasta IS NULL AND deletedAt IS NULL;
GO


/* ── rv_donador · identidad y contacto ─────────────────────────────────────────
   Las columnas curp/email/telefono/celular/direccion en claro quedan OBSOLETAS
   tras el cifrado en reposo (RV-8.4): el valor vive en *_cifrado/_cifrada. Se
   conservan nulas hasta confirmar la migración en producción.
   `codigo_registro` es opaco (RVMX- + 12 base32); el default de la BD genera uno
   con NEWID() para inserciones directas, y la API lo genera en Node. */
CREATE TABLE dbo.rv_donador (
    id                   int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    codigo_registro      nvarchar(20)  NOT NULL DEFAULT (
        N'RVMX-'
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)
        + SUBSTRING(N'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ABS(CHECKSUM(NEWID())) % 32 + 1, 1)),

    -- Identidad
    nombre               nvarchar(50)  NOT NULL,
    apellido_pat         nvarchar(50)  NOT NULL,
    apellido_mat         nvarchar(50)  NULL,
    fecha_nacimiento     date          NOT NULL,
    sexo_id              int           NOT NULL REFERENCES dbo.rv_cat_sexo (id),
    curp                 nvarchar(18)  NULL,          -- OBSOLETA: ver curp_cifrado
    estado_civil_id      int           NULL REFERENCES dbo.rv_cat_estado_civil (id),
    escolaridad_id       int           NULL REFERENCES dbo.rv_cat_escolaridad (id),
    ocupacion_id         int           NULL REFERENCES dbo.rv_cat_ocupacion (id),

    -- Contacto
    email                nvarchar(150) NULL,          -- OBSOLETA: ver email_cifrado
    email_hash           nvarchar(64)  NOT NULL,      -- SHA-256 determinista: buscar sin descifrar
    telefono             nvarchar(30)  NULL,
    celular              nvarchar(30)  NULL,

    -- Domicilio
    direccion            nvarchar(255) NULL,
    codigo_postal        nvarchar(10)  NULL,
    pais_id              int           NULL REFERENCES dbo.rv_cat_pais (id),
    estado_id            int           NULL REFERENCES dbo.rv_cat_estado (id),
    municipio_id         int           NULL REFERENCES dbo.rv_cat_municipio (id),

    -- Estado en el registro
    estatus              nvarchar(20)  NOT NULL DEFAULT 'pre_registro',
    email_verificado     bit           NOT NULL DEFAULT 0,
    activo               bit           NOT NULL DEFAULT 1,
    motivo_baja          nvarchar(255) NULL,

    -- Ciclo de vida del dato (LGPDPPSO: bloqueo previo a la supresión)
    ciclo_dato           nvarchar(15)  NOT NULL DEFAULT 'activo',
    fecha_bloqueo        datetimeoffset(3) NULL,
    fecha_supresion      datetimeoffset(3) NULL,

    -- Trazabilidad del consentimiento informado
    aviso_privacidad_id  int           NULL REFERENCES dbo.rv_aviso_privacidad (id),

    -- Cifrado en reposo (RV-8.4). NVARCHAR(MAX): la longitud del cifrado depende del valor.
    curp_cifrado         nvarchar(max) NULL,          -- AES-256-GCM  version:iv:tag:datos (base64)
    curp_indice          nvarchar(64)  NULL,          -- HMAC-SHA256 del CURP: buscar y garantizar unicidad
    email_cifrado        nvarchar(max) NULL,
    telefono_cifrado     nvarchar(max) NULL,
    celular_cifrado      nvarchar(max) NULL,
    direccion_cifrada    nvarchar(max) NULL,
    cifrado_en           datetimeoffset(3) NULL,

    -- Disposición a donar (declaración de voluntad, sección 1 del cuestionario)
    acepta_donar         bit           NOT NULL DEFAULT 0,
    fecha_acepta_donar   datetimeoffset(3) NULL,

    -- Campos clínicos (se capturan en la toma de muestra, no en el registro en línea)
    grupo_sanguineo      nvarchar(3)   NULL,
    rh                   nvarchar(1)   NULL,
    peso_kg              decimal(5,2)  NULL,          -- mínimo 40 kg: aféresis no viable por debajo
    cmv_serologia        nvarchar(15)  NULL,
    fecha_datos_clinicos datetimeoffset(3) NULL,

    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,

    /* La collation del servidor es CI: BIN2 hace que [A-Z2-7] acepte solo mayúsculas. */
    CONSTRAINT ck_rv_donador_codigo    CHECK (codigo_registro COLLATE Latin1_General_100_BIN2 LIKE
        'RVMX-[A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7][A-Z2-7]'),
    CONSTRAINT ck_rv_donador_estatus   CHECK (estatus IN (
                                          'pre_registro','verificado','elegible',
                                          'tipificado','disponible','suspendido','baja')),
    CONSTRAINT ck_rv_donador_ciclo     CHECK (ciclo_dato IN ('activo','bloqueado','suprimido')),
    CONSTRAINT ck_rv_donador_bloqueo   CHECK (
                                          (ciclo_dato = 'activo'    AND fecha_bloqueo IS NULL) OR
                                          (ciclo_dato = 'bloqueado' AND fecha_bloqueo IS NOT NULL) OR
                                          (ciclo_dato = 'suprimido' AND fecha_supresion IS NOT NULL)),
    CONSTRAINT ck_rv_donador_grupo_sanguineo CHECK (grupo_sanguineo IS NULL OR grupo_sanguineo IN ('A','B','AB','O')),
    CONSTRAINT ck_rv_donador_rh        CHECK (rh IS NULL OR rh IN ('+','-')),
    CONSTRAINT ck_rv_donador_peso      CHECK (peso_kg IS NULL OR (peso_kg >= 40 AND peso_kg <= 300)),
    CONSTRAINT ck_rv_donador_cmv       CHECK (cmv_serologia IS NULL OR cmv_serologia IN ('positivo','negativo','indeterminado'))
);
GO

/* Unicidad filtrada por deletedAt: no bloquea un re-registro legítimo tras una baja lógica.
   El código de registro es UNIQUE total: nunca se reutiliza. La FK de rv_donador_hla apunta aquí.
   curp_indice es NULLable y SQL Server trata los NULL como iguales en un índice único, por eso
   el filtro incluye IS NOT NULL (en PostgreSQL varios NULL conviven sin filtro). */
CREATE UNIQUE INDEX ux_rv_donador_codigo       ON dbo.rv_donador (codigo_registro);
CREATE UNIQUE INDEX ux_rv_donador_curp_indice  ON dbo.rv_donador (curp_indice) WHERE deletedAt IS NULL AND curp_indice IS NOT NULL;
CREATE UNIQUE INDEX ux_rv_donador_email        ON dbo.rv_donador (email_hash)  WHERE deletedAt IS NULL;

CREATE INDEX ix_rv_donador_estatus    ON dbo.rv_donador (estatus)      WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_donador_ciclo      ON dbo.rv_donador (ciclo_dato)   WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_donador_estado     ON dbo.rv_donador (estado_id)    WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_donador_municipio  ON dbo.rv_donador (municipio_id) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_donador_creado     ON dbo.rv_donador (createdAt);
/* Sustituye al índice trigram de PostgreSQL: SQL Server no tiene equivalente. Sirve a las
   búsquedas por prefijo de apellido; el LIKE '%x%' recorre el padrón (es aceptable a este volumen). */
CREATE INDEX ix_rv_donador_nombre     ON dbo.rv_donador (apellido_pat, apellido_mat, nombre) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_donador_sin_cifrar ON dbo.rv_donador (id) WHERE cifrado_en IS NULL;
GO


/* ── rv_donador_otp · verificación de correo ───────────────────────────────── */
CREATE TABLE dbo.rv_donador_otp (
    id           bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    donador_id   int           NOT NULL REFERENCES dbo.rv_donador (id) ON DELETE CASCADE,
    otp_hash     nvarchar(64)  NOT NULL,          -- SHA-256; el OTP nunca se guarda en claro
    expira_en    datetimeoffset(3) NOT NULL,
    intentos     smallint      NOT NULL DEFAULT 0,
    usado        bit           NOT NULL DEFAULT 0,
    usado_en     datetimeoffset(3) NULL,
    ip_solicitud varchar(45)   NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_otp_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_otp_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_otp_intentos CHECK (intentos >= 0 AND intentos <= 10)
);
GO
/* Un solo OTP vivo por donador: al emitir uno nuevo hay que invalidar el anterior */
CREATE UNIQUE INDEX ux_rv_donador_otp_vigente ON dbo.rv_donador_otp (donador_id) WHERE usado = 0 AND deletedAt IS NULL;
CREATE INDEX ix_rv_donador_otp_expira ON dbo.rv_donador_otp (expira_en) WHERE usado = 0;
GO


/* ── rv_elegibilidad · evaluación clínica (histórico, nunca se sobrescribe) ───
   Se pierde el índice GIN sobre `respuestas`: SQL Server 2012 no tiene JSON. */
CREATE TABLE dbo.rv_elegibilidad (
    id                   bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    donador_id           int           NOT NULL REFERENCES dbo.rv_donador (id) ON DELETE CASCADE,
    respuestas           nvarchar(max) NOT NULL,      -- JSON
    resultado            nvarchar(25)  NOT NULL,
    motivos              nvarchar(max) NOT NULL DEFAULT '[]',   -- JSON
    bloqueado_hasta      date          NULL,
    version_cuestionario nvarchar(20)  NOT NULL,
    clues_evaluacion     nvarchar(11)  NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_elegibilidad_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_elegibilidad_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_elegibilidad_resultado CHECK (
        resultado IN ('apto','no_apto_temporal','no_apto_permanente')),
    CONSTRAINT ck_rv_elegibilidad_bloqueo CHECK (
        (resultado = 'no_apto_temporal' AND bloqueado_hasta IS NOT NULL) OR
        (resultado <> 'no_apto_temporal' AND bloqueado_hasta IS NULL))
);
GO
CREATE INDEX ix_rv_elegibilidad_donador   ON dbo.rv_elegibilidad (donador_id, createdAt DESC);
CREATE INDEX ix_rv_elegibilidad_resultado ON dbo.rv_elegibilidad (resultado);
GO


/* ── rv_consentimiento · evidencia legal · INMUTABLE ───────────────────────────
   El trigger tg_rv_consentimiento_inmutable (009) impide UPDATE y DELETE, incluido
   el borrado lógico de Sequelize. Configurar el modelo con paranoid: false. */
CREATE TABLE dbo.rv_consentimiento (
    id               bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    donador_id       int           NOT NULL REFERENCES dbo.rv_donador (id),
    version_documento nvarchar(20) NOT NULL,
    hash_documento   nvarchar(64)  NOT NULL,      -- SHA-256 del texto exacto aceptado
    firma_path       nvarchar(500) NULL,          -- PNG de la firma, almacenamiento cifrado
    ip_origen        varchar(45)   NULL,
    user_agent       nvarchar(500) NULL,
    pdf_path         nvarchar(500) NULL,
    pdf_hash         nvarchar(64)  NULL,
    fecha_aceptacion datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_consentimiento_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_consentimiento_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE INDEX ix_rv_consentimiento_donador ON dbo.rv_consentimiento (donador_id, fecha_aceptacion DESC);
GO
