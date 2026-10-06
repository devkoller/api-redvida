/* =============================================================================
   RedVidaMX · 008 · Configuración de cumplimiento y federación
   Equivale a la parte de tablas de sql/11_config_cumplimiento.sql (los campos
   clínicos de rv_donador ya están en 003; las semillas van en 011).

   Convierte los dos bloqueantes institucionales (B-1 régimen de protección de
   datos, B-2 federación con RNT/WMDA) en CONFIGURACIÓN: cambiar de régimen es
   actualizar filas, no migrar el esquema.
   ============================================================================= */

/* ── rv_config_cumplimiento · parámetros del régimen aplicable ─────────────────
   Clave-valor tipado y con vigencia. NO es rv_cms_config: aquello lo edita el
   capturista del sitio; esto tiene efectos legales.
   "Una sola fila vigente por clave" la garantiza tg_rv_config_cumpl_vigencia (009). */
CREATE TABLE dbo.rv_config_cumplimiento (
    id                int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave             nvarchar(80)  NOT NULL,
    valor             nvarchar(max) NULL,
    tipo              nvarchar(15)  NOT NULL DEFAULT 'texto',
    grupo             nvarchar(40)  NOT NULL DEFAULT 'general',
    descripcion       nvarchar(500) NULL,
    fundamento_legal  nvarchar(500) NULL,     -- sin esto, un plazo es un número mágico
    confirmado        bit           NOT NULL DEFAULT 0,   -- 0 = provisional, pendiente de validación jurídica
    vigente_desde     datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
    vigente_hasta     datetimeoffset(3) NULL,
    actualizado_por   int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_config_cumplimiento_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_config_cumplimiento_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_config_cumpl_tipo CHECK (tipo IN ('texto','numero','booleano','json')),
    CONSTRAINT ck_rv_config_cumpl_grupo CHECK (grupo IN (
        'regimen','responsable','autoridad','plazos','federacion','retencion'))
);
GO
CREATE INDEX ix_rv_config_cumpl_vigente ON dbo.rv_config_cumplimiento (clave)
    WHERE vigente_hasta IS NULL AND deletedAt IS NULL;
CREATE INDEX ix_rv_config_cumpl_grupo ON dbo.rv_config_cumplimiento (grupo)
    WHERE vigente_hasta IS NULL AND deletedAt IS NULL;
GO


/* ── rv_cat_registro_externo · registros con los que se puede federar ──────────
   `formato_regex` se conserva como TEXTO: la validación la hace la aplicación
   (RegExp de JavaScript), no la base. */
CREATE TABLE dbo.rv_cat_registro_externo (
    id            int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave         nvarchar(30)  NOT NULL,      -- 'RNT', 'WMDA'
    nombre        nvarchar(150) NOT NULL,
    ambito        nvarchar(20)  NOT NULL,      -- nacional | internacional
    formato_regex nvarchar(200) NULL,
    descripcion   nvarchar(500) NULL,
    activo        bit           NOT NULL DEFAULT 0,   -- 0 hasta resolver el bloqueante B-2
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_registro_externo_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cat_registro_externo_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_registro_ext_ambito CHECK (ambito IN ('nacional','internacional'))
);
GO
CREATE UNIQUE INDEX ux_rv_cat_registro_externo_clave ON dbo.rv_cat_registro_externo (clave) WHERE deletedAt IS NULL;
GO


/* ── rv_donador_identificador · identificadores externos del donador ───────────
   Cero, uno o varios por donador (GRID de WMDA, identificador del RNT...). Tabla y
   no columnas: federarse con un registro nuevo no requiere migración. Se vincula por
   codigo_registro, igual que el perfil HLA. */
CREATE TABLE dbo.rv_donador_identificador (
    id                   bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    codigo_registro      nvarchar(20)  NOT NULL REFERENCES dbo.rv_donador (codigo_registro),
    registro_externo_id  int           NOT NULL REFERENCES dbo.rv_cat_registro_externo (id),
    identificador        nvarchar(50)  NOT NULL,
    fecha_sincronizacion datetimeoffset(3) NULL,   -- NULL = solo asignado
    asignado_por         int           NULL REFERENCES dbo.rv_usuario (id),
    notas                nvarchar(500) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_identificador_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_donador_identificador_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_donador_identificador
    ON dbo.rv_donador_identificador (codigo_registro, registro_externo_id) WHERE deletedAt IS NULL;
CREATE UNIQUE INDEX ux_rv_donador_identificador_valor
    ON dbo.rv_donador_identificador (registro_externo_id, identificador) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_donador_identificador_codigo
    ON dbo.rv_donador_identificador (codigo_registro) WHERE deletedAt IS NULL;
GO
