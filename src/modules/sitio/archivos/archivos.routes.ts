import { Router, type NextFunction, type Request, type Response } from 'express'
import type { UploadedFile } from 'express-fileupload'
import { environment } from '@/config/environment'
import { requirePermission, verifyToken } from '@/middlewares'
import { assertAccesoSitio } from '../sitio.access'
import { idDeRuta, responder, rutaAsync, SitioError } from '../sitio.errors'
import { verificarFirma } from '../sitio.firma'
import { cuerpo, erroresPorCampo, usuario } from '../sitio.http'
import { SITIO_EDITAR, SITIO_VIEW } from '../sitio.permissions'
import {
  abrirContenido,
  actualizarArchivo,
  actualizarArchivoSchema,
  eliminarArchivo,
  filtrosSchema,
  listarArchivos,
  metaCargaSchema,
  obtenerArchivo,
  subirArchivos,
} from './archivos.service'

/**
 * Biblioteca de archivos del sitio.
 *   /sitios/:sitioId/archivos     listar (GET) · subir (POST multipart, campo "archivos")
 *   /archivos/:id                 detalle con "dónde se usa" · editar metadatos · eliminar
 *   /archivos/:id/contenido       binario (Bearer, o URL firmada para <img>/<a> del panel)
 *
 * El multipart lo recibe `express-fileupload`, montado para toda la app con el tope
 * MAX_UPLOAD_MB; aquí se aplica además el de la biblioteca (SITIO_MAX_ARCHIVO_MB).
 */
export const archivosRouter = Router()

export const MAX_ARCHIVOS_POR_CARGA = 20

/** Los archivos del campo "archivos" en la forma que espera el service. */
function recibidos(req: Request): Array<{ originalname: string; buffer: Buffer }> {
  const campo = (req.files as Record<string, UploadedFile | UploadedFile[]> | null | undefined)?.archivos
  const lista = campo === undefined ? [] : Array.isArray(campo) ? campo : [campo]
  if (lista.length > MAX_ARCHIVOS_POR_CARGA) {
    throw new SitioError(`Son demasiados archivos en una sola carga (máximo ${MAX_ARCHIVOS_POR_CARGA}).`, 400)
  }
  const tope = environment.sitio.maxFileMb * 1024 * 1024
  const grande = lista.find((f) => f.size > tope || f.truncated)
  if (grande) throw new SitioError(`Un archivo pasa de ${environment.sitio.maxFileMb} MB, el máximo permitido.`, 413)
  return lista.map((f) => ({ originalname: f.name, buffer: f.data }))
}

const autenticado = [verifyToken, requirePermission(...SITIO_VIEW)]

archivosRouter.get(
  '/sitios/:sitioId/archivos',
  ...autenticado,
  rutaAsync(async (req, res) => {
    const filtros = filtrosSchema.safeParse(req.query)
    if (!filtros.success) throw new SitioError('Filtros inválidos.', 400, erroresPorCampo(filtros.error))
    responder(res, 200, await listarArchivos(usuario(req), idDeRuta(req.params.sitioId, 'sitio'), filtros.data))
  }),
)

archivosRouter.post(
  '/sitios/:sitioId/archivos',
  ...autenticado,
  requirePermission(...SITIO_EDITAR),
  rutaAsync(async (req, res) => {
    const sitioId = idDeRuta(req.params.sitioId, 'sitio')
    const meta = cuerpo(req, metaCargaSchema)
    const resultados = await subirArchivos(usuario(req), sitioId, recibidos(req), meta)
    // 201 si entró al menos uno; 422 si TODOS fallaron (cada uno trae su motivo).
    const algunoEntro = resultados.some((r) => r.ok)
    responder(res, algunoEntro ? 201 : 422, resultados, algunoEntro ? '' : 'No se pudo guardar ningún archivo.')
  }),
)

archivosRouter.get(
  '/archivos/:archivoId',
  ...autenticado,
  rutaAsync(async (req, res) => {
    responder(res, 200, await obtenerArchivo(usuario(req), idDeRuta(req.params.archivoId, 'archivo')))
  }),
)

archivosRouter.put(
  '/archivos/:archivoId',
  ...autenticado,
  requirePermission(...SITIO_EDITAR),
  rutaAsync(async (req, res) => {
    const archivoId = idDeRuta(req.params.archivoId, 'archivo')
    responder(res, 200, await actualizarArchivo(usuario(req), archivoId, cuerpo(req, actualizarArchivoSchema)))
  }),
)

archivosRouter.delete(
  '/archivos/:archivoId',
  ...autenticado,
  requirePermission(...SITIO_EDITAR),
  rutaAsync(async (req, res) => {
    await eliminarArchivo(req, usuario(req), idDeRuta(req.params.archivoId, 'archivo'))
    responder(res, 200, { ok: true })
  }),
)

/** Content-Disposition con nombre UTF-8 (RFC 6266/5987) y respaldo ASCII. */
function disposicion(modo: 'inline' | 'attachment', nombre: string): string {
  const ascii = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `${modo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`
}

/**
 * Binario de un archivo de la biblioteca (privada). Dos formas de autorizar:
 *  - URL firmada (`?sitio=&exp=&firma=`, ver sitio.firma.ts): la usan <img> y los enlaces
 *    de la vista previa, que no pueden mandar el header Authorization.
 *  - Bearer normal, con acceso de lectura al sitio.
 */
archivosRouter.get(
  '/archivos/:archivoId/contenido',
  async (req: Request, res: Response, next: NextFunction) => {
    if (req.query.firma === undefined) return next()
    try {
      const archivoId = idDeRuta(req.params.archivoId, 'archivo')
      const sitioQuery = Number(req.query.sitio)
      const archivo = await abrirContenido(archivoId)
      if (archivo.sitioId !== sitioQuery || !verificarFirma(sitioQuery, req.query.exp, req.query.firma)) {
        archivo.stream.destroy()
        responder(res, 403, null, 'El enlace caducó. Recarga la pantalla.')
        return
      }
      enviar(req, res, archivo)
    } catch (error) {
      if (error instanceof SitioError) {
        responder(res, error.status, null, error.message)
        return
      }
      next(error)
    }
  },
  ...autenticado,
  rutaAsync(async (req, res) => {
    const archivoId = idDeRuta(req.params.archivoId, 'archivo')
    const archivo = await abrirContenido(archivoId)
    try {
      await assertAccesoSitio(usuario(req), archivo.sitioId, 'ver')
    } catch (error) {
      archivo.stream.destroy()
      throw error
    }
    enviar(req, res, archivo)
  }),
)

function enviar(req: Request, res: Response, archivo: Awaited<ReturnType<typeof abrirContenido>>) {
  const modo = req.query.modo === 'descargar' ? 'attachment' : 'inline'
  res.setHeader('Content-Type', archivo.mime)
  res.setHeader('Content-Length', String(archivo.bytes))
  res.setHeader('Content-Disposition', disposicion(modo, archivo.nombre))
  res.setHeader('X-Content-Type-Options', 'nosniff')
  // Privado: puede ser un borrador. El contenido es inmutable por sha, así que 5 min de caché del navegador está bien.
  res.setHeader('Cache-Control', 'private, max-age=300')
  res.setHeader('ETag', `"${archivo.sha256}"`)
  if (req.headers['if-none-match'] === `"${archivo.sha256}"`) {
    archivo.stream.destroy()
    res.status(304).end()
    return
  }
  archivo.stream.on('error', (error) => {
    console.error('[sitio] error leyendo archivo', error)
    if (!res.headersSent) res.status(500).end()
    else res.destroy(error)
  })
  archivo.stream.pipe(res)
}
