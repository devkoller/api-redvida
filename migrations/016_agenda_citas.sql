/* Agenda de toma de muestra. Las horas se guardan separadas de la fecha para
   conservar la regla operativa en hora local del centro, no en UTC. */
CREATE TABLE dbo.rv_bloqueo_agenda (
    id int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    fecha date NOT NULL,
    motivo nvarchar(255) NULL,
    bloqueado_por int NULL REFERENCES dbo.rv_usuario(id),
    createdAt datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_bloqueo_agenda_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_bloqueo_agenda_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_bloqueo_agenda_fecha ON dbo.rv_bloqueo_agenda(fecha) WHERE deletedAt IS NULL;
GO
CREATE TABLE dbo.rv_cita (
    id int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    donador_id int NOT NULL REFERENCES dbo.rv_donador(id),
    fecha date NOT NULL,
    hora time(0) NOT NULL,
    estatus nvarchar(20) NOT NULL CONSTRAINT DF_rv_cita_estatus DEFAULT 'programada',
    motivo_cancelacion nvarchar(255) NULL,
    atendida_por int NULL REFERENCES dbo.rv_usuario(id),
    cancelada_por int NULL REFERENCES dbo.rv_usuario(id),
    createdAt datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cita_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_cita_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt datetimeoffset(3) NULL,
    CONSTRAINT ck_rv_cita_estatus CHECK (estatus IN ('programada','atendida','cancelada')),
    CONSTRAINT ck_rv_cita_hora CHECK (hora >= '08:00' AND hora < '16:00' AND DATEPART(minute, hora) IN (0,20,40))
);
GO
CREATE UNIQUE INDEX ux_rv_cita_horario_activo ON dbo.rv_cita(fecha, hora) WHERE deletedAt IS NULL AND estatus = 'programada';
CREATE UNIQUE INDEX ux_rv_cita_donador_activa ON dbo.rv_cita(donador_id) WHERE deletedAt IS NULL AND estatus = 'programada';
CREATE INDEX ix_rv_cita_fecha ON dbo.rv_cita(fecha, estatus) WHERE deletedAt IS NULL;
GO
