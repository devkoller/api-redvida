/* =============================================================================
   RedVidaMX · 006 · Cumplimiento normativo (LGPDPPSO / LFPDPPP)
   Equivale a sql/06_cumplimiento.sql (+ rv_retencion_ejecucion del parche 14).
   rv_aviso_privacidad se declara en 003 porque rv_donador la referencia.
   ============================================================================= */

/* ── rv_solicitud_arco · ejercicio de derechos del titular ─────────────────── */
CREATE TABLE dbo.rv_solicitud_arco (
    id                     bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    folio                  nvarchar(20)  NOT NULL,      -- folio público entregado al titular
    donador_id             int           NULL REFERENCES dbo.rv_donador (id),
    tipo                   nvarchar(15)  NOT NULL,

    solicitante_nombre     nvarchar(200) NOT NULL,
    solicitante_email      nvarchar(150) NOT NULL,
    solicitante_telefono   nvarchar(30)  NULL,
    identificacion_path    nvarchar(500) NULL,          -- acreditación de identidad, cifrada
    descripcion            nvarchar(max) NOT NULL,

    estatus                nvarchar(20)  NOT NULL DEFAULT 'recibida',
    fecha_solicitud        datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
    fecha_limite_respuesta date          NOT NULL,      -- calculada al recibir, según el plazo legal
    fecha_respuesta        datetimeoffset(3) NULL,
    respuesta              nvarchar(max) NULL,
    usuario_atiende        int           NULL REFERENCES dbo.rv_usuario (id),

    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_solicitud_arco_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_solicitud_arco_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,

    CONSTRAINT ck_rv_arco_tipo CHECK (tipo IN (
        'acceso','rectificacion','cancelacion','oposicion','portabilidad','revocacion')),
    CONSTRAINT ck_rv_arco_estatus CHECK (estatus IN (
        'recibida','en_analisis','prevencion','procedente','improcedente','atendida')),
    CONSTRAINT ck_rv_arco_email CHECK (
        solicitante_email COLLATE Latin1_General_100_BIN2 = LOWER(solicitante_email) COLLATE Latin1_General_100_BIN2),
    CONSTRAINT ck_rv_arco_cierre CHECK (
        (estatus IN ('atendida','improcedente') AND fecha_respuesta IS NOT NULL) OR
        (estatus NOT IN ('atendida','improcedente')))
);
GO
CREATE UNIQUE INDEX ux_rv_arco_folio ON dbo.rv_solicitud_arco (folio);
CREATE INDEX ix_rv_arco_estatus ON dbo.rv_solicitud_arco (estatus) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_arco_donador ON dbo.rv_solicitud_arco (donador_id);
/* Semáforo de vencimiento del panel: solo solicitudes abiertas */
CREATE INDEX ix_rv_arco_vencimiento ON dbo.rv_solicitud_arco (fecha_limite_respuesta)
    WHERE estatus <> 'atendida' AND estatus <> 'improcedente' AND deletedAt IS NULL;
GO


/* ── rv_revocacion_consentimiento · retiro del registro ────────────────────────
   Al procesar una revocación con alcance = total: rv_donador.ciclo_dato ->
   bloqueado, estatus -> baja y rv_donador_hla.disponible -> 0. Lo hace el trigger
   tg_rv_revocacion_cascada (009), de modo que el efecto ocurre aunque alguien
   inserte la revocación por SQL directo. */
CREATE TABLE dbo.rv_revocacion_consentimiento (
    id                  bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    donador_id          int           NOT NULL REFERENCES dbo.rv_donador (id),
    solicitud_arco_id   bigint        NULL REFERENCES dbo.rv_solicitud_arco (id),
    alcance             nvarchar(20)  NOT NULL,
    motivo              nvarchar(max) NULL,
    fecha_revocacion    datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
    procesada           bit           NOT NULL DEFAULT 0,
    procesada_por       int           NULL REFERENCES dbo.rv_usuario (id),
    fecha_procesamiento datetimeoffset(3) NULL,
    notificado_titular  bit           NOT NULL DEFAULT 0,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_revocacion_consentimiento_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_revocacion_consentimiento_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_revocacion_alcance CHECK (alcance IN ('total','solo_contacto')),
    CONSTRAINT ck_rv_revocacion_procesada CHECK (
        (procesada = 1 AND fecha_procesamiento IS NOT NULL) OR procesada = 0)
);
GO
CREATE INDEX ix_rv_revocacion_donador ON dbo.rv_revocacion_consentimiento (donador_id);
CREATE INDEX ix_rv_revocacion_pendiente ON dbo.rv_revocacion_consentimiento (fecha_revocacion)
    WHERE procesada = 0 AND deletedAt IS NULL;
GO


/* ── rv_vulneracion · registro de incidentes de seguridad ──────────────────── */
CREATE TABLE dbo.rv_vulneracion (
    id                    bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    fecha_ocurrencia      datetimeoffset(3) NULL,
    fecha_deteccion       datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
    tipo                  nvarchar(30)  NOT NULL,
    severidad             nvarchar(10)  NOT NULL DEFAULT 'media',
    descripcion           nvarchar(max) NOT NULL,
    datos_afectados       nvarchar(max) NOT NULL DEFAULT '[]',   -- JSON
    titulares_afectados   int           NOT NULL DEFAULT 0,
    acciones_correctivas  nvarchar(max) NULL,
    notificado_titulares  bit           NOT NULL DEFAULT 0,
    fecha_notificacion    datetimeoffset(3) NULL,
    notificado_autoridad  bit           NOT NULL DEFAULT 0,
    fecha_notif_autoridad datetimeoffset(3) NULL,
    cerrada               bit           NOT NULL DEFAULT 0,
    registrado_por        int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_vulneracion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_vulneracion_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_vulneracion_tipo CHECK (tipo IN (
        'perdida','acceso_no_autorizado','alteracion','destruccion','divulgacion')),
    CONSTRAINT ck_rv_vulneracion_severidad CHECK (severidad IN ('baja','media','alta','critica'))
);
GO
CREATE INDEX ix_rv_vulneracion_abiertas ON dbo.rv_vulneracion (fecha_deteccion DESC) WHERE cerrada = 0;
GO


/* ── rv_retencion_politica · política de conservación ──────────────────────── */
CREATE TABLE dbo.rv_retencion_politica (
    id               int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    entidad          nvarchar(100) NOT NULL,      -- nombre de tabla o concepto
    descripcion      nvarchar(255) NOT NULL,
    periodo_meses    int           NOT NULL,
    accion_al_vencer nvarchar(15)  NOT NULL,
    fundamento_legal nvarchar(255) NULL,
    activo           bit           NOT NULL DEFAULT 1,
    ultima_ejecucion datetimeoffset(3) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_retencion_politica_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_retencion_politica_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_retencion_accion CHECK (accion_al_vencer IN ('bloquear','suprimir','anonimizar')),
    CONSTRAINT ck_rv_retencion_periodo CHECK (periodo_meses > 0)
);
GO
CREATE UNIQUE INDEX ux_rv_retencion_entidad ON dbo.rv_retencion_politica (entidad) WHERE deletedAt IS NULL;
GO


/* ── rv_retencion_ejecucion · bitácora de la rutina de retención ───────────────
   Toda ejecución real referencia la simulación que la precedió: nadie suprime
   datos sin haber visto antes qué iba a suprimir. */
CREATE TABLE dbo.rv_retencion_ejecucion (
    id                bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    politica_id       int           NOT NULL REFERENCES dbo.rv_retencion_politica (id),
    simulacion        bit           NOT NULL,
    huella            nvarchar(64)  NOT NULL,     -- huella del conjunto afectado: enlaza simulación y ejecución
    total_afectados   int           NOT NULL,
    identificadores   nvarchar(max) NULL,         -- JSON: qué se tocó
    simulacion_id     bigint        NULL REFERENCES dbo.rv_retencion_ejecucion (id),
    usuario_id        int           NULL REFERENCES dbo.rv_usuario (id),
    usuario_nombre    nvarchar(150) NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_retencion_ejecucion_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_retencion_ejecucion_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_retencion_ejecucion_origen CHECK (simulacion = 1 OR simulacion_id IS NOT NULL)
);
GO
CREATE INDEX ix_rv_retencion_ejecucion_politica ON dbo.rv_retencion_ejecucion (politica_id, createdAt DESC);
GO


/* ── rv_auditoria · bitácora inmutable ─────────────────────────────────────────
   El trigger tg_rv_auditoria_inmutable (009) impide UPDATE y DELETE. */
CREATE TABLE dbo.rv_auditoria (
    id             bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    usuario_id     int           NULL REFERENCES dbo.rv_usuario (id),
    usuario_nombre nvarchar(150) NULL,           -- desnormalizado: sobrevive al borrado del usuario
    accion         nvarchar(50)  NOT NULL,       -- 'crear','actualizar','revelar','publicar'...
    entidad        nvarchar(100) NOT NULL,
    entidad_id     nvarchar(50)  NULL,
    datos_antes    nvarchar(max) NULL,           -- JSON
    datos_despues  nvarchar(max) NULL,           -- JSON
    ip             varchar(45)   NULL,
    user_agent     nvarchar(500) NULL,
    ruta           nvarchar(255) NULL,
    metodo_http    nvarchar(10)  NULL,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_auditoria_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_auditoria_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE INDEX ix_rv_auditoria_fecha   ON dbo.rv_auditoria (createdAt DESC);
CREATE INDEX ix_rv_auditoria_usuario ON dbo.rv_auditoria (usuario_id, createdAt DESC);
CREATE INDEX ix_rv_auditoria_entidad ON dbo.rv_auditoria (entidad, entidad_id);
CREATE INDEX ix_rv_auditoria_accion  ON dbo.rv_auditoria (accion);
GO
