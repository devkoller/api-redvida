import { Router } from 'express'
import { requirePermission, verifyToken } from '@/middlewares'
import { idDeRuta, responder, rutaAsync } from '../sitio.errors'
import { cuerpo, usuario } from '../sitio.http'
import { SITIO_EDITAR, SITIO_PUBLICAR, SITIO_VIEW } from '../sitio.permissions'
import {
  actualizarEstructura,
  crearPagina,
  descartarCambios,
  despublicarPagina,
  eliminarPagina,
  guardarBorrador,
  historialPublicacion,
  listarPaginas,
  listarVersiones,
  moverPagina,
  obtenerPagina,
  obtenerVersion,
  publicarPagina,
  restaurarVersion,
  vistaPrevia,
} from './paginas.service'
import {
  crearPaginaSchema,
  despublicarSchema,
  eliminarSchema,
  estructuraSchema,
  guardarSchema,
  moverSchema,
  publicarSchema,
  restaurarSchema,
} from './paginas.types'

/**
 * Páginas de un sitio: árbol (= menú), versiones del contenido y publicación.
 *   /sitios/:sitioId/paginas            listar · crear
 *   /paginas/:id                        detalle (borrador + publicada) · eliminar
 *   /paginas/:id/estructura|mover       etiqueta, dirección, inicio, posición en el menú
 *   /paginas/:id/versiones              historial · guardar borrador (POST)
 *   /paginas/:id/versiones/:v           una versión · /restaurar
 *   /paginas/:id/publicar|despublicar   requieren `.publicar` y rol de publicador
 *   /paginas/:id/vista-previa           PaginaPublica del borrador (o ?version=)
 */
export const paginasRouter = Router()

const ver = [verifyToken, requirePermission(...SITIO_VIEW)]
const editar = [...ver, requirePermission(...SITIO_EDITAR)]
const publicar = [...ver, requirePermission(...SITIO_PUBLICAR)]

const pid = (v: unknown) => idDeRuta(v, 'página')

paginasRouter.get(
  '/sitios/:sitioId/paginas',
  ...ver,
  rutaAsync(async (req, res) => {
    responder(res, 200, await listarPaginas(usuario(req), idDeRuta(req.params.sitioId, 'sitio')))
  }),
)

paginasRouter.post(
  '/sitios/:sitioId/paginas',
  ...editar,
  rutaAsync(async (req, res) => {
    const sitioId = idDeRuta(req.params.sitioId, 'sitio')
    responder(res, 201, await crearPagina(usuario(req), sitioId, cuerpo(req, crearPaginaSchema)))
  }),
)

paginasRouter.get(
  '/paginas/:paginaId',
  ...ver,
  rutaAsync(async (req, res) => {
    responder(res, 200, await obtenerPagina(usuario(req), pid(req.params.paginaId)))
  }),
)

paginasRouter.delete(
  '/paginas/:paginaId',
  ...editar,
  rutaAsync(async (req, res) => {
    await eliminarPagina(req, usuario(req), pid(req.params.paginaId), cuerpo(req, eliminarSchema).motivo)
    responder(res, 200, { ok: true })
  }),
)

paginasRouter.put(
  '/paginas/:paginaId/estructura',
  ...editar,
  rutaAsync(async (req, res) => {
    responder(res, 200, await actualizarEstructura(usuario(req), pid(req.params.paginaId), cuerpo(req, estructuraSchema)))
  }),
)

paginasRouter.put(
  '/paginas/:paginaId/mover',
  ...editar,
  rutaAsync(async (req, res) => {
    responder(res, 200, await moverPagina(usuario(req), pid(req.params.paginaId), cuerpo(req, moverSchema)))
  }),
)

paginasRouter.get(
  '/paginas/:paginaId/versiones',
  ...ver,
  rutaAsync(async (req, res) => {
    responder(res, 200, await listarVersiones(usuario(req), pid(req.params.paginaId)))
  }),
)

paginasRouter.post(
  '/paginas/:paginaId/versiones',
  ...editar,
  rutaAsync(async (req, res) => {
    responder(res, 201, await guardarBorrador(usuario(req), pid(req.params.paginaId), cuerpo(req, guardarSchema)))
  }),
)

paginasRouter.get(
  '/paginas/:paginaId/versiones/:versionId',
  ...ver,
  rutaAsync(async (req, res) => {
    responder(res, 200, await obtenerVersion(usuario(req), pid(req.params.paginaId), idDeRuta(req.params.versionId, 'versión')))
  }),
)

paginasRouter.post(
  '/paginas/:paginaId/versiones/:versionId/restaurar',
  ...editar,
  rutaAsync(async (req, res) => {
    const { basadaEnVersionId, nota } = cuerpo(req, restaurarSchema)
    const data = await restaurarVersion(usuario(req), pid(req.params.paginaId), idDeRuta(req.params.versionId, 'versión'), basadaEnVersionId, nota)
    responder(res, 201, data)
  }),
)

paginasRouter.post(
  '/paginas/:paginaId/descartar-cambios',
  ...editar,
  rutaAsync(async (req, res) => {
    responder(res, 200, await descartarCambios(usuario(req), pid(req.params.paginaId)))
  }),
)

paginasRouter.post(
  '/paginas/:paginaId/publicar',
  ...publicar,
  rutaAsync(async (req, res) => {
    responder(res, 200, await publicarPagina(req, usuario(req), pid(req.params.paginaId), cuerpo(req, publicarSchema)))
  }),
)

paginasRouter.post(
  '/paginas/:paginaId/despublicar',
  ...publicar,
  rutaAsync(async (req, res) => {
    responder(res, 200, await despublicarPagina(req, usuario(req), pid(req.params.paginaId), cuerpo(req, despublicarSchema).motivo))
  }),
)

paginasRouter.get(
  '/paginas/:paginaId/publicaciones',
  ...ver,
  rutaAsync(async (req, res) => {
    responder(res, 200, await historialPublicacion(usuario(req), pid(req.params.paginaId)))
  }),
)

paginasRouter.get(
  '/paginas/:paginaId/vista-previa',
  ...ver,
  rutaAsync(async (req, res) => {
    const version = req.query.version === undefined ? undefined : idDeRuta(req.query.version, 'versión')
    responder(res, 200, await vistaPrevia(usuario(req), pid(req.params.paginaId), version))
  }),
)
