/* =============================================================================
   RedVidaMX · 014 · Permiso para administrar el cuestionario de elegibilidad
   =============================================================================
   Se otorga SOLO a `admin`, y a propósito no a `validador_clinico`: las
   preguntas y los periodos de bloqueo siguen pendientes de validación y firma
   del responsable clínico (riesgo 2 del plan), así que editarlas es una
   decisión de gobierno del producto, no de operación clínica del día a día.
   Si más adelante se decide delegarlo, se le otorga a otro rol desde el propio
   panel de "Usuarios y roles" — no requiere otra migración.
   ============================================================================= */

INSERT INTO dbo.rv_permiso (clave, modulo, accion, descripcion)
SELECT N'elegibilidad:config', N'elegibilidad', N'config',
       N'Administrar las preguntas del cuestionario de elegibilidad y sus periodos de descarte o diferimiento'
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.rv_permiso WHERE clave = N'elegibilidad:config' AND deletedAt IS NULL
);
GO

INSERT INTO dbo.rv_rol_permiso (rol_id, permiso_id)
SELECT r.id, p.id
  FROM dbo.rv_rol r
  CROSS JOIN dbo.rv_permiso p
 WHERE r.clave = N'admin'
   AND r.deletedAt IS NULL
   AND p.clave = N'elegibilidad:config'
   AND p.deletedAt IS NULL
   AND NOT EXISTS (
       SELECT 1 FROM dbo.rv_rol_permiso x
        WHERE x.rol_id = r.id AND x.permiso_id = p.id AND x.deletedAt IS NULL
   );
GO
