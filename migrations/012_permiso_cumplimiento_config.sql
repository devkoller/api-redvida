/* =============================================================================
   RedVidaMX · 012 · Permiso para administrar la configuración de cumplimiento
   =============================================================================
   El propio comentario de 008_config_cumplimiento.sql (migrado del `sql/`
   original de PostgreSQL) ya anticipaba este permiso: "esto tiene efectos
   legales y solo debe tocarlo quien tenga el permiso `cumplimiento:config`".
   Nunca se llegó a sembrar. Lo agrega esta migración, junto con el menú de
   administración de `rv_config_cumplimiento` (RV-11): quién es el
   responsable del tratamiento, el régimen aplicable, los plazos de ARCO y la
   federación con RNT/WMDA — es decir, los bloqueantes B-1/B-2 convertidos en
   datos (ver BLOQUEANTES_inicio.md).

   Se otorga a `admin` y a `oficial_privacidad`: es la misma distribución que
   `admin:audit`, y por la misma razón — es quien atiende ARCO y responde ante
   la autoridad de protección de datos, así que es quien debe poder mantener
   actualizado el régimen y los plazos vigentes.
   ============================================================================= */

INSERT INTO dbo.rv_permiso (clave, modulo, accion, descripcion)
SELECT N'cumplimiento:config', N'cumplimiento', N'config',
       N'Administrar la configuración de cumplimiento: régimen aplicable, datos del responsable, plazos de ARCO y federación con registros externos'
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.rv_permiso WHERE clave = N'cumplimiento:config' AND deletedAt IS NULL
);
GO

INSERT INTO dbo.rv_rol_permiso (rol_id, permiso_id)
SELECT r.id, p.id
  FROM dbo.rv_rol r
  CROSS JOIN dbo.rv_permiso p
 WHERE r.clave IN (N'admin', N'oficial_privacidad')
   AND r.deletedAt IS NULL
   AND p.clave = N'cumplimiento:config'
   AND p.deletedAt IS NULL
   AND NOT EXISTS (
       SELECT 1 FROM dbo.rv_rol_permiso x
        WHERE x.rol_id = r.id AND x.permiso_id = p.id AND x.deletedAt IS NULL
   );
GO
