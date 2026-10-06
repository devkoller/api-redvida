/* La agenda puede bloquear un día completo (hora NULL) o una sola franja. */
ALTER TABLE dbo.rv_bloqueo_agenda ADD hora time(0) NULL;
GO
DROP INDEX ux_rv_bloqueo_agenda_fecha ON dbo.rv_bloqueo_agenda;
GO
CREATE UNIQUE INDEX ux_rv_bloqueo_agenda_fecha_hora ON dbo.rv_bloqueo_agenda(fecha, hora) WHERE deletedAt IS NULL;
GO
CREATE TABLE dbo.rv_config_agenda (
    id int NOT NULL PRIMARY KEY CONSTRAINT CK_rv_config_agenda_unica CHECK (id = 1),
    hora_inicio time(0) NOT NULL CONSTRAINT DF_rv_config_agenda_inicio DEFAULT '08:00',
    hora_fin time(0) NOT NULL CONSTRAINT DF_rv_config_agenda_fin DEFAULT '16:00',
    intervalo_minutos smallint NOT NULL CONSTRAINT DF_rv_config_agenda_intervalo DEFAULT 20,
    actualizado_por int NULL REFERENCES dbo.rv_usuario(id),
    createdAt datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_config_agenda_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_config_agenda_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt datetimeoffset(3) NULL,
    CONSTRAINT CK_rv_config_agenda_rango CHECK (hora_inicio < hora_fin),
    CONSTRAINT CK_rv_config_agenda_intervalo CHECK (intervalo_minutos IN (10,15,20,30,40,60))
);
GO
INSERT INTO dbo.rv_config_agenda(id, hora_inicio, hora_fin, intervalo_minutos) VALUES (1,'08:00','16:00',20);
GO
