import type { Request } from 'express'
import { assertAccesoSitio, rolDe } from '../sitio.access'
import { auditar } from '../sitio.audit'
import { consultarUno, ejecutar, enTransaccion, fechaIso } from '../sitio.db'
import { SitioError } from '../sitio.errors'
import type { Sitio, SitioResumen, Usuario } from '../sitio.types'
import { invalidarFoto } from '../publico/foto'
import { CLAVE_SITIO } from './sitio.clave'
import type { ConfigSitio } from './sitios.types'

type Fila = Record<string, unknown>

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))

function aSitio(r: Fila): Sitio {
  return {
    id: Number(r.id),
    clave: String(r.clave),
    nombre: String(r.nombre),
    nombreCorto: str(r.nombre_corto),
    descripcion: str(r.descripcion),
    dominio: str(r.dominio),
    tema: String(r.tema),
    logoArchivoId: r.logo_archivo_id === null || r.logo_archivo_id === undefined ? null : Number(r.logo_archivo_id),
    contactoCorreo: str(r.contacto_correo),
    contactoTelefono: str(r.contacto_telefono),
    contactoDireccion: str(r.contacto_direccion),
    pieTexto: str(r.pie_texto),
    estado: r.estado as Sitio['estado'],
    creadoPor: String(r.creado_por),
    createdAt: fechaIso(r.createdAt),
    updatedAt: fechaIso(r.updatedAt),
  }
}

const SELECT_RESUMEN = `
  SELECT s.*,
         (SELECT COUNT(*) FROM dbo.rv_sitio_pagina p WHERE p.sitio_id = s.id AND p.deletedAt IS NULL) AS n_paginas,
         (SELECT COUNT(*) FROM dbo.rv_sitio_pagina p WHERE p.sitio_id = s.id AND p.deletedAt IS NULL
             AND p.estado IN ('publicada', 'con_cambios')) AS n_publicadas,
         (SELECT COUNT(*) FROM dbo.rv_sitio_archivo a WHERE a.sitio_id = s.id AND a.deletedAt IS NULL) AS n_archivos
    FROM dbo.rv_sitio s`

function aResumen(r: Fila, u: Usuario): SitioResumen {
  return {
    ...aSitio(r),
    miRol: rolDe(u),
    paginas: Number(r.n_paginas ?? 0),
    paginasPublicadas: Number(r.n_publicadas ?? 0),
    archivos: Number(r.n_archivos ?? 0),
  }
}


/** Id del sitio de RedVida. Se resuelve una vez por proceso. */
let idSitio: number | null = null
export async function idSitioRedVida(): Promise<number> {
  if (idSitio !== null) return idSitio
  const fila = await consultarUno<{ id: number }>(`SELECT id FROM dbo.rv_sitio WHERE clave = :clave AND deletedAt IS NULL`, { clave: CLAVE_SITIO })
  if (!fila) throw new SitioError('El sitio de RedVida no está dado de alta. Corre la migración 024.', 503)
  idSitio = Number(fila.id)
  return idSitio
}

export async function obtenerSitio(u: Usuario, sitioId: number): Promise<SitioResumen> {
  await assertAccesoSitio(u, sitioId, 'ver')
  const fila = await consultarUno<Fila>(`${SELECT_RESUMEN} WHERE s.id = :sitioId AND s.deletedAt IS NULL`, { sitioId })
  if (!fila) throw new SitioError('El sitio no existe.', 404)
  return aResumen(fila, u)
}

/** El sitio de RedVida, para el panel (no hay listado de sitios). */
export async function obtenerSitioActual(u: Usuario): Promise<SitioResumen> {
  return obtenerSitio(u, await idSitioRedVida())
}

/** El logo debe ser una imagen de la biblioteca del MISMO sitio. */
async function validarLogo(sitioId: number, logoArchivoId: number | null): Promise<void> {
  if (logoArchivoId === null) return
  const fila = await consultarUno<{ mime: string }>(
    `SELECT mime FROM dbo.rv_sitio_archivo WHERE id = :id AND sitio_id = :sitioId AND deletedAt IS NULL`,
    { id: logoArchivoId, sitioId },
  )
  if (!fila) throw new SitioError('El logo no está en la biblioteca de este sitio.', 400)
  if (!fila.mime.startsWith('image/')) throw new SitioError('El logo debe ser una imagen.', 400)
}

/** Datos generales, contacto, pie y logo (administrador del sitio). */
export async function configurarSitio(req: Request, u: Usuario, sitioId: number, input: ConfigSitio): Promise<SitioResumen> {
  await assertAccesoSitio(u, sitioId, 'administrar')
  await validarLogo(sitioId, input.logoArchivoId)
  await enTransaccion(async (t) => {
    await ejecutar(
      `UPDATE dbo.rv_sitio
          SET nombre = :nombre, nombre_corto = :nombreCorto, descripcion = :descripcion, tema = :tema,
              logo_archivo_id = :logoArchivoId, contacto_correo = :contactoCorreo,
              contacto_telefono = :contactoTelefono, contacto_direccion = :contactoDireccion,
              pie_texto = :pieTexto, updatedAt = SYSDATETIMEOFFSET()
        WHERE id = :sitioId AND deletedAt IS NULL`,
      { ...input, sitioId },
      t,
    )
    await auditar(req, u, 'SITIO_CONFIGURAR', { sitioId, cambios: Object.keys(input) }, t)
  })
  invalidarFoto()
  return obtenerSitio(u, sitioId)
}
