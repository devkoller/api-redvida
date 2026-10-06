/* =============================================================================
   RedVidaMX · 019 · Permiso para eliminar donadores (herramienta de pruebas)
   =============================================================================
   `donador:delete` permite borrar un donador desde el panel para repetir
   pruebas de registro (libera su correo y CURP). Se otorga SOLO a `admin`.
   Además el servidor lo bloquea en producción salvo que se active
   PERMITIR_ELIMINAR_DONADORES=true.
   ============================================================================= */

INSERT INTO dbo.rv_permiso (clave, modulo, accion, descripcion)
SELECT N'donador:delete', N'donador', N'delete',
       N'Eliminar un donador y liberar su correo y CURP (pruebas)'
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.rv_permiso WHERE clave = N'donador:delete' AND deletedAt IS NULL
);
GO

INSERT INTO dbo.rv_rol_permiso (rol_id, permiso_id)
SELECT r.id, p.id
  FROM dbo.rv_rol r
  CROSS JOIN dbo.rv_permiso p
 WHERE r.clave = N'admin'
   AND r.deletedAt IS NULL
   AND p.clave = N'donador:delete'
   AND p.deletedAt IS NULL
   AND NOT EXISTS (
       SELECT 1 FROM dbo.rv_rol_permiso x
        WHERE x.rol_id = r.id AND x.permiso_id = p.id AND x.deletedAt IS NULL
   );
GO
