/* País, estado y municipio del donador ahora son los códigos de los catálogos de
   hcg_produccion (ld1/ld2/ld3: codigo_ld1, codigo_ld2, codigo_ld3). Esas tablas
   viven en otra base, así que no puede haber FK: se retiran las que apuntaban a
   rv_cat_pais / rv_cat_estado / rv_cat_municipio. Las columnas se conservan.

   Los nombres de las FK los puso SQL Server (no se nombraron en la 003), por eso
   se buscan en el catálogo en vez de escribirlos.

   Los ids viejos (rv_cat_*) no coinciden con los codigo_ld*: se ponen en NULL
   para no mostrar un lugar equivocado. */
DECLARE @sql nvarchar(max) = N'';

SELECT @sql = @sql + N'ALTER TABLE dbo.rv_donador DROP CONSTRAINT ' + QUOTENAME(fk.name) + N';' + CHAR(10)
  FROM sys.foreign_keys fk
  JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
  JOIN sys.columns c ON c.object_id = fkc.parent_object_id AND c.column_id = fkc.parent_column_id
 WHERE fk.parent_object_id = OBJECT_ID(N'dbo.rv_donador')
   AND c.name IN (N'pais_id', N'estado_id', N'municipio_id');

EXEC sys.sp_executesql @sql;
GO
UPDATE dbo.rv_donador
   SET pais_id = NULL, estado_id = NULL, municipio_id = NULL
 WHERE pais_id IS NOT NULL OR estado_id IS NOT NULL OR municipio_id IS NOT NULL;
GO
