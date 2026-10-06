/* =============================================================================
   RedVidaMX · 002 · Usuarios administrativos, roles y permisos (RBAC)
   Equivale a sql/02_rbac.sql.

   Se crea antes que las tablas de negocio porque casi todas referencian
   rv_usuario en campos de trazabilidad. Los donadores NO son usuarios: no
   tienen contraseña ni sesión, se identifican por OTP contra su correo.

   Los usuarios administrativos de RedVida son PROPIOS (rv_usuario), no
   Sigma_User: el sistema tiene su propio RBAC y su propio ciclo de vida.
   ============================================================================= */

CREATE TABLE dbo.rv_usuario (
    id                    int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    usuario               nvarchar(50)  NOT NULL,
    email                 nvarchar(150) NOT NULL,
    nombre                nvarchar(150) NOT NULL,
    password_hash         nvarchar(255) NOT NULL,     -- bcrypt cost >= 12
    activo                bit           NOT NULL DEFAULT 1,
    debe_cambiar_password bit           NOT NULL DEFAULT 1,
    intentos_fallidos     smallint      NOT NULL DEFAULT 0,
    bloqueado_hasta       datetimeoffset(3) NULL,
    ultimo_acceso         datetimeoffset(3) NULL,
    mfa_habilitado        bit           NOT NULL DEFAULT 0,
    mfa_secret            nvarchar(255) NULL,         -- TOTP, cifrado en la capa de aplicación
    mfa_codigos_respaldo  nvarchar(max) NULL,         -- JSON: hashes de códigos de un solo uso
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_usuario_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_usuario_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_usuario_email_lower CHECK (
        email COLLATE Latin1_General_100_BIN2 = LOWER(email) COLLATE Latin1_General_100_BIN2)
);
GO
CREATE UNIQUE INDEX ux_rv_usuario_usuario ON dbo.rv_usuario (usuario) WHERE deletedAt IS NULL;
CREATE UNIQUE INDEX ux_rv_usuario_email   ON dbo.rv_usuario (email)   WHERE deletedAt IS NULL;
GO


/* Sesiones / refresh tokens rotativos.
   `reemplazada_por` es un puntero histórico al token que sustituyó a este.
   Sin FK: SQL Server no admite una FK autorreferenciada con acción referencial
   (ON DELETE SET NULL) y la purga de tokens vencidos borra filas físicamente. */
CREATE TABLE dbo.rv_usuario_sesion (
    id                 bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    usuario_id         int           NOT NULL REFERENCES dbo.rv_usuario (id) ON DELETE CASCADE,
    refresh_token_hash nvarchar(64)  NOT NULL,        -- SHA-256; nunca el token en claro
    expira_en          datetimeoffset(3) NOT NULL,
    revocada           bit           NOT NULL DEFAULT 0,
    revocada_en        datetimeoffset(3) NULL,
    reemplazada_por    bigint        NULL,
    ip                 varchar(45)   NULL,
    user_agent         nvarchar(500) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_usuario_sesion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_usuario_sesion_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_usuario_sesion_token ON dbo.rv_usuario_sesion (refresh_token_hash);
CREATE INDEX ix_rv_usuario_sesion_usuario ON dbo.rv_usuario_sesion (usuario_id) WHERE revocada = 0;
CREATE INDEX ix_rv_usuario_sesion_expira  ON dbo.rv_usuario_sesion (expira_en)  WHERE revocada = 0;
GO


CREATE TABLE dbo.rv_rol (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(50)  NOT NULL,   -- admin, operador, validador_clinico...
    nombre       nvarchar(100) NOT NULL,
    descripcion  nvarchar(255) NULL,
    es_sistema   bit           NOT NULL DEFAULT 0,  -- protege roles base de borrado
    activo       bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_rol_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_rol_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_rol_clave ON dbo.rv_rol (clave) WHERE deletedAt IS NULL;
GO


CREATE TABLE dbo.rv_permiso (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave        nvarchar(50)  NOT NULL,   -- 'donador:reveal'
    modulo       nvarchar(30)  NOT NULL,   -- 'donador'
    accion       nvarchar(30)  NOT NULL,   -- 'reveal'
    descripcion  nvarchar(500) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_permiso_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_permiso_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_permiso_clave ON dbo.rv_permiso (clave) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_permiso_modulo ON dbo.rv_permiso (modulo);
GO


/* `asignado_por` no lleva ON DELETE SET NULL: dos FK hacia rv_usuario desde la
   misma tabla con acción referencial son "múltiples rutas de cascada" para SQL
   Server. Los usuarios se dan de baja de forma lógica, nunca se borran. */
CREATE TABLE dbo.rv_usuario_rol (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    usuario_id   int           NOT NULL REFERENCES dbo.rv_usuario (id) ON DELETE CASCADE,
    rol_id       int           NOT NULL REFERENCES dbo.rv_rol (id),
    asignado_por int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_usuario_rol_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_usuario_rol_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_usuario_rol ON dbo.rv_usuario_rol (usuario_id, rol_id) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_usuario_rol_usuario ON dbo.rv_usuario_rol (usuario_id) WHERE deletedAt IS NULL;
GO


CREATE TABLE dbo.rv_rol_permiso (
    id           int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    rol_id       int           NOT NULL REFERENCES dbo.rv_rol (id) ON DELETE CASCADE,
    permiso_id   int           NOT NULL REFERENCES dbo.rv_permiso (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_rol_permiso_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_rol_permiso_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_rol_permiso ON dbo.rv_rol_permiso (rol_id, permiso_id) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_rol_permiso_rol ON dbo.rv_rol_permiso (rol_id) WHERE deletedAt IS NULL;
GO
