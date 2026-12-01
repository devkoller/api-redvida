/* =============================================================================
   RedVidaMX · 027 · Contador de vistas de las páginas del sitio
   =============================================================================
   Una fila por página y por día con cuántas veces se abrió. El total de una
   noticia es la suma de sus días; «últimos 30 días», la suma de esos días.
   Agregar por día (y no una fila por visita) mantiene la tabla chica y no guarda
   nada de quien visita: ni IP ni navegador.

   Lo escribe la ruta pública POST /v1/sitio/vistas, que solo cuenta páginas
   publicadas, descarta buscadores y no repite a la misma persona en 30 minutos.
   ============================================================================= */

CREATE TABLE dbo.rv_sitio_vista (
    pagina_id  int  NOT NULL REFERENCES dbo.rv_sitio_pagina (id),
    dia        date NOT NULL,
    vistas     int  NOT NULL CONSTRAINT DF_rv_sitio_vista_vistas DEFAULT 0,
    CONSTRAINT pk_rv_sitio_vista PRIMARY KEY (pagina_id, dia),
    CONSTRAINT ck_rv_sitio_vista_vistas CHECK (vistas >= 0)
);
GO
