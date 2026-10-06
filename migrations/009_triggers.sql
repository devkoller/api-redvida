/* =============================================================================
   RedVidaMX · 009 · Triggers: updatedAt, inmutabilidad y revocación en cascada
   Equivale a sql/08_triggers.sql.

   SQL Server no tiene triggers BEFORE ni OLD/NEW: todo es AFTER (o INSTEAD OF) y
   trabaja sobre las tablas `inserted`/`deleted`, SIEMPRE por conjuntos (un
   trigger corre una vez por sentencia, no por fila).

   Las tablas con triggers exigen `hasTrigger: true` en Sequelize (ya va en
   `define` global de src/config/db/redvida.ts): sin él, el INSERT ... OUTPUT
   INSERTED de Sequelize falla contra una tabla con triggers habilitados.
   ============================================================================= */

/* ── 1. updatedAt automático ──────────────────────────────────────────────────
   Sequelize escribe updatedAt desde la aplicación, pero cualquier UPDATE directo
   (mantenimiento, correcciones manuales) lo dejaría desactualizado. Este trigger
   garantiza el valor con la hora real del servidor (SYSDATETIMEOFFSET, la hora de
   cada sentencia — no la de inicio de la transacción).

   Se generan por tabla: recorre las que tienen columna updatedAt y engancha un
   trigger. Es idempotente (borra y recrea). Se excluyen las tres tablas
   inmutables, donde cualquier UPDATE está prohibido. La recursión directa de un
   trigger sobre su propia tabla está desactivada por defecto en SQL Server. */
DECLARE @tabla sysname, @sql nvarchar(max);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT t.name
      FROM sys.tables t
      JOIN sys.columns c ON c.object_id = t.object_id AND c.name = 'updatedAt'
     WHERE t.schema_id = SCHEMA_ID('dbo')
       AND t.name LIKE 'rv[_]%'
       AND t.name NOT IN ('rv_consentimiento', 'rv_auditoria', 'rv_revelacion');
OPEN c;
FETCH NEXT FROM c INTO @tabla;
WHILE @@FETCH_STATUS = 0
BEGIN
    IF OBJECT_ID('dbo.tg_' + @tabla + '_updated', 'TR') IS NOT NULL
        EXEC('DROP TRIGGER dbo.tg_' + @tabla + '_updated');
    SET @sql = N'CREATE TRIGGER dbo.tg_' + @tabla + N'_updated ON dbo.' + QUOTENAME(@tabla) + N'
AFTER UPDATE AS
BEGIN
    SET NOCOUNT ON;
    UPDATE t SET updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.' + QUOTENAME(@tabla) + N' t
      JOIN inserted i ON i.id = t.id;
END';
    EXEC (@sql);
    FETCH NEXT FROM c INTO @tabla;
END
CLOSE c; DEALLOCATE c;
GO


/* ── 2. Inmutabilidad de las tablas de evidencia ───────────────────────────────
   rv_consentimiento : evidencia legal del consentimiento informado
   rv_auditoria      : bitácora de accesos y cambios
   rv_revelacion     : resolución de código a identidad

   Bloquea también el borrado lógico de Sequelize (`paranoid: true` es un UPDATE
   que escribe deletedAt): es intencional. Configurar estos modelos con
   `paranoid: false`. Es un trigger AFTER que deshace la transacción y lanza el
   error, porque un INSTEAD OF no es admisible en tablas que reciben una acción
   referencial en cascada. */
CREATE TRIGGER dbo.tg_rv_consentimiento_inmutable ON dbo.rv_consentimiento
AFTER UPDATE, DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;
    ROLLBACK TRANSACTION;
    THROW 51001, 'La tabla rv_consentimiento es inmutable por requisito normativo: no admite UPDATE ni DELETE (solo INSERT).', 1;
END;
GO
CREATE TRIGGER dbo.tg_rv_auditoria_inmutable ON dbo.rv_auditoria
AFTER UPDATE, DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;
    ROLLBACK TRANSACTION;
    THROW 51002, 'La tabla rv_auditoria es inmutable por requisito normativo: no admite UPDATE ni DELETE (solo INSERT).', 1;
END;
GO
CREATE TRIGGER dbo.tg_rv_revelacion_inmutable ON dbo.rv_revelacion
AFTER UPDATE, DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;
    ROLLBACK TRANSACTION;
    THROW 51003, 'La tabla rv_revelacion es inmutable por requisito normativo: no admite UPDATE ni DELETE (solo INSERT).', 1;
END;
GO


/* ── 3. Inmutabilidad parcial del snapshot publicado del CMS ───────────────────
   El contenido de una versión publicada no puede cambiar (si pudiera, el
   historial dejaría de ser confiable). Sí se permite archivarla: es solo un
   cambio de estado. */
CREATE TRIGGER dbo.tg_rv_cms_version_inmutable ON dbo.rv_cms_version
AFTER UPDATE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1 FROM inserted i JOIN deleted d ON d.id = i.id
         WHERE i.contenido_json <> d.contenido_json
            OR i.numero_version <> d.numero_version
            OR i.pagina_id      <> d.pagina_id)
    BEGIN
        ROLLBACK TRANSACTION;
        THROW 51004, 'El contenido de una versión publicada del CMS es inmutable. Para cambiar el sitio, publique una versión nueva.', 1;
    END
END;
GO


/* ── 4. Revocación del consentimiento · efecto en cascada ──────────────────────
   El comportamiento crítico del sistema (RV-8.7). Al marcar una revocación total
   como procesada:
     1. El donador pasa a ciclo_dato = 'bloqueado' y estatus = 'baja'.
     2. Sus perfiles HLA pasan a disponible = 0.
     3. Desaparece de toda búsqueda de compatibilidad DE INMEDIATO, porque los
        índices del motor son filtrados sobre disponible = 1.
   Vive en la base y no solo en el servicio para que el efecto sea inviolable.
   Cubre INSERT además de UPDATE: una revocación insertada ya procesada también
   dispara la cascada. Solo actúa en la transición a procesada = 1. */
CREATE TRIGGER dbo.tg_rv_revocacion_cascada ON dbo.rv_revocacion_consentimiento
AFTER INSERT, UPDATE AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @r TABLE (id bigint, donador_id int, alcance nvarchar(20), procesada_por int, codigo_registro nvarchar(20));

    INSERT INTO @r (id, donador_id, alcance, procesada_por, codigo_registro)
    SELECT i.id, i.donador_id, i.alcance, i.procesada_por, d.codigo_registro
      FROM inserted i
      JOIN dbo.rv_donador d ON d.id = i.donador_id
      LEFT JOIN deleted o ON o.id = i.id
     WHERE i.procesada = 1 AND (o.id IS NULL OR o.procesada = 0);

    IF NOT EXISTS (SELECT 1 FROM @r) RETURN;

    UPDATE d SET ciclo_dato    = 'bloqueado',
                 estatus       = 'baja',
                 activo        = 0,
                 fecha_bloqueo = COALESCE(d.fecha_bloqueo, SYSDATETIMEOFFSET()),
                 motivo_baja   = N'Revocación del consentimiento por el titular',
                 updatedAt     = SYSDATETIMEOFFSET()
      FROM dbo.rv_donador d JOIN @r r ON r.donador_id = d.id AND r.alcance = 'total';

    UPDATE h SET disponible = 0, updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.rv_donador_hla h JOIN @r r ON r.codigo_registro = h.codigo_registro AND r.alcance = 'total'
     WHERE h.disponible = 1;

    /* solo_contacto: el perfil sigue disponible para búsquedas, pero no se le contacta */
    UPDATE d SET estatus     = 'suspendido',
                 motivo_baja = N'El titular revocó el consentimiento de contacto',
                 updatedAt   = SYSDATETIMEOFFSET()
      FROM dbo.rv_donador d JOIN @r r ON r.donador_id = d.id AND r.alcance = 'solo_contacto';

    INSERT INTO dbo.rv_auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
    SELECT r.procesada_por, 'revocacion_procesada', 'rv_donador', CAST(r.donador_id AS nvarchar(50)),
           N'{"alcance":"' + r.alcance + N'","revocacion_id":' + CAST(r.id AS nvarchar(30))
           + N',"codigo_registro":"' + r.codigo_registro + N'"}'
      FROM @r r;
END;
GO


/* ── 5. Coherencia del ciclo de vida del dato ──────────────────────────────────
   Bloquear o suprimir un donador desde cualquier vía (retención, ARCO, acción
   administrativa) debe sacar sus perfiles HLA de las búsquedas. El borrado lógico
   (deletedAt) también cuenta: sin esa condición, un destroy() de Sequelize dejaba
   al donador fuera del padrón pero visible en las búsquedas. */
CREATE TRIGGER dbo.tg_rv_donador_sync_hla ON dbo.rv_donador
AFTER UPDATE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT (UPDATE(ciclo_dato) OR UPDATE(estatus) OR UPDATE(deletedAt)) RETURN;

    UPDATE h SET disponible = 0, updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.rv_donador_hla h
      JOIN inserted i ON i.codigo_registro = h.codigo_registro
      JOIN deleted  o ON o.id = i.id
     WHERE h.disponible = 1
       AND (i.ciclo_dato <> o.ciclo_dato OR i.estatus <> o.estatus
            OR ISNULL(CONVERT(nvarchar(40), i.deletedAt, 126), '') <> ISNULL(CONVERT(nvarchar(40), o.deletedAt, 126), ''))
       AND (i.deletedAt IS NOT NULL OR i.ciclo_dato IN ('bloqueado','suprimido') OR i.estatus IN ('baja','suspendido'));

    UPDATE h SET disponible = 1, updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.rv_donador_hla h
      JOIN inserted i ON i.codigo_registro = h.codigo_registro
      JOIN deleted  o ON o.id = i.id
     WHERE h.disponible = 0
       AND (i.ciclo_dato <> o.ciclo_dato OR i.estatus <> o.estatus
            OR ISNULL(CONVERT(nvarchar(40), i.deletedAt, 126), '') <> ISNULL(CONVERT(nvarchar(40), o.deletedAt, 126), ''))
       AND i.deletedAt IS NULL AND i.ciclo_dato = 'activo' AND i.estatus IN ('tipificado','disponible');
END;
GO


/* ── 6. Vigencia única del aviso de privacidad ─────────────────────────────────
   Al publicar un aviso nuevo, cierra el anterior. Como SQL Server no tiene
   triggers BEFORE, el cierre ocurre DESPUÉS de insertar (por eso no hay índice
   único parcial sobre "vigente": impediría insertar el nuevo antes del cierre). */
CREATE TRIGGER dbo.tg_rv_aviso_vigencia ON dbo.rv_aviso_privacidad
AFTER INSERT AS
BEGIN
    SET NOCOUNT ON;
    UPDATE a SET vigente_hasta = i.vigente_desde, updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.rv_aviso_privacidad a
      JOIN inserted i ON i.id <> a.id
     WHERE i.vigente_hasta IS NULL AND i.activo = 1
       AND a.vigente_hasta IS NULL AND a.activo = 1 AND a.deletedAt IS NULL;
END;
GO


/* ── 7. Vigencia única de la configuración de cumplimiento ─────────────────────
   Al publicar un valor nuevo para una clave, cierra la vigencia del anterior:
   el histórico no se pierde. */
CREATE TRIGGER dbo.tg_rv_config_cumpl_vigencia ON dbo.rv_config_cumplimiento
AFTER INSERT AS
BEGIN
    SET NOCOUNT ON;
    UPDATE c SET vigente_hasta = SYSDATETIMEOFFSET(), updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.rv_config_cumplimiento c
      JOIN inserted i ON i.clave = c.clave AND i.id <> c.id
     WHERE i.vigente_hasta IS NULL
       AND c.vigente_hasta IS NULL AND c.deletedAt IS NULL;
END;
GO
