/* =============================================================================
   RedVidaMX · 015 · Retira el permiso `cumplimiento:config`
   =============================================================================
   Deshace la migración 012. La pantalla de administración de bloqueantes
   B-1/B-2 que ese permiso protegía se quitó del panel: no era lo que se
   necesitaba (la necesidad real era administrar el cuestionario de
   elegibilidad, cubierta por `elegibilidad:config` en la migración 014).

   Las migraciones no se editan una vez aplicadas (ver `migrations/README.md`),
   así que esto es una migración nueva que revierte la 012, no un cambio sobre
   ella. Baja lógica, igual que cualquier borrado de este proyecto: primero se
   sueltan las asignaciones a roles y despues el permiso mismo.
   ============================================================================= */

UPDATE dbo.rv_rol_permiso
   SET deletedAt = SYSDATETIMEOFFSET()
 WHERE deletedAt IS NULL
   AND permiso_id IN (SELECT id FROM dbo.rv_permiso WHERE clave = N'cumplimiento:config');
GO

UPDATE dbo.rv_permiso
   SET deletedAt = SYSDATETIMEOFFSET()
 WHERE clave = N'cumplimiento:config'
   AND deletedAt IS NULL;
GO
