/* =============================================================================
   RedVidaMX · 021 · Documento de consentimiento informado, versionado en BD
   =============================================================================
   Hasta ahora el texto vivía en `documentos/v1.md`. Para que el equipo de
   contenido pueda publicar versiones nuevas desde el panel, el texto pasa a la
   base, con el mismo diseño que `rv_aviso_privacidad`:
     - una fila por versión, **inmutable**: editar crea `vN+1`;
     - `hash_contenido` = SHA-256 del texto exacto (es la evidencia de qué firmó
       cada persona; `rv_consentimiento.hash_documento` apunta a él);
     - una sola versión vigente: el trigger cierra la anterior tras insertar.
   La versión `v1` se publica sola al arrancar el servidor, desde el archivo.
   ============================================================================= */

CREATE TABLE dbo.rv_consentimiento_documento (
    id             int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    version        nvarchar(20)  NOT NULL,      -- 'v1', 'v2'...
    contenido      nvarchar(max) NOT NULL,      -- Markdown (v1) o HTML sanitizado (editadas en el panel)
    hash_contenido nvarchar(64)  NOT NULL,
    vigente_desde  datetimeoffset(3) NOT NULL,
    vigente_hasta  datetimeoffset(3) NULL,
    activo         bit           NOT NULL DEFAULT 1,
    createdAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_consent_doc_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt    datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_consent_doc_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt    datetimeoffset(3) NULL
);
GO
CREATE UNIQUE INDEX ux_rv_consent_doc_version ON dbo.rv_consentimiento_documento (version) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_consent_doc_vigente ON dbo.rv_consentimiento_documento (activo) WHERE vigente_hasta IS NULL AND deletedAt IS NULL;
GO

CREATE TRIGGER dbo.tg_rv_consent_doc_vigencia ON dbo.rv_consentimiento_documento
AFTER INSERT AS
BEGIN
    SET NOCOUNT ON;
    UPDATE a SET vigente_hasta = i.vigente_desde, updatedAt = SYSDATETIMEOFFSET()
      FROM dbo.rv_consentimiento_documento a
      JOIN inserted i ON i.id <> a.id
     WHERE i.vigente_hasta IS NULL AND i.activo = 1
       AND a.vigente_hasta IS NULL AND a.activo = 1 AND a.deletedAt IS NULL;
END;
GO
