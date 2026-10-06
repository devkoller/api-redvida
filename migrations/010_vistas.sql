/* =============================================================================
   RedVidaMX · 010 · Vistas
   Equivale a la vista de sql/02_rbac.sql y a la versión final de
   vw_rv_cifrado_estado (sql/16_cifrado_limpieza.sql).
   ============================================================================= */

/* Permisos efectivos: usuario -> roles -> permisos. El middleware de permisos la
   consulta en vez de armar el JOIN cada vez. */
CREATE VIEW dbo.vw_rv_permisos_efectivos AS
SELECT DISTINCT
    u.id            AS usuario_id,
    u.usuario,
    p.clave         AS permiso,
    p.modulo,
    p.accion
FROM dbo.rv_usuario u
JOIN dbo.rv_usuario_rol ur ON ur.usuario_id = u.id AND ur.deletedAt IS NULL
JOIN dbo.rv_rol r          ON r.id = ur.rol_id     AND r.deletedAt IS NULL AND r.activo = 1
JOIN dbo.rv_rol_permiso rp ON rp.rol_id = r.id     AND rp.deletedAt IS NULL
JOIN dbo.rv_permiso p      ON p.id = rp.permiso_id AND p.deletedAt IS NULL
WHERE u.deletedAt IS NULL
  AND u.activo = 1;
GO

/* Estado del cifrado en reposo, derivado de los datos y no de una marca. Una fila
   está cifrada si tiene texto cifrado y no le queda nada en claro. No expone ningún
   valor. `pendientes` y `*_en_claro` deben ser 0 antes de abrir el registro. */
CREATE VIEW dbo.vw_rv_cifrado_estado AS
WITH evaluadas AS (
    SELECT
        CASE WHEN curp_cifrado IS NOT NULL THEN 1 ELSE 0 END          AS tiene_cifrado,
        CASE WHEN ISNULL(curp, '')      <> '' THEN 1 ELSE 0 END       AS curp_claro,
        CASE WHEN ISNULL(email, '')     <> '' THEN 1 ELSE 0 END       AS email_claro,
        CASE WHEN ISNULL(telefono, '')  <> '' THEN 1 ELSE 0 END       AS telefono_claro,
        CASE WHEN ISNULL(celular, '')   <> '' THEN 1 ELSE 0 END       AS celular_claro,
        CASE WHEN ISNULL(direccion, '') <> '' THEN 1 ELSE 0 END       AS direccion_claro
    FROM dbo.rv_donador
    WHERE deletedAt IS NULL
)
SELECT
    COUNT(*) AS total_donadores,
    ISNULL(SUM(CASE WHEN tiene_cifrado = 1
                     AND curp_claro + email_claro + telefono_claro + celular_claro + direccion_claro = 0
                    THEN 1 ELSE 0 END), 0) AS cifrados,
    ISNULL(SUM(CASE WHEN tiene_cifrado = 0
                     OR curp_claro + email_claro + telefono_claro + celular_claro + direccion_claro > 0
                    THEN 1 ELSE 0 END), 0) AS pendientes,
    ISNULL(SUM(curp_claro), 0)      AS curp_en_claro,
    ISNULL(SUM(email_claro), 0)     AS email_en_claro,
    ISNULL(SUM(telefono_claro), 0)  AS telefono_en_claro,
    ISNULL(SUM(direccion_claro), 0) AS direccion_en_claro
FROM evaluadas;
GO
