import { Router } from 'express'
import { requirePermission, verifyToken } from '@/middlewares'
import { idDeRuta, responder, rutaAsync } from '../sitio.errors'
import { cuerpo, usuario } from '../sitio.http'
import { firmarSitio } from '../sitio.firma'
import { assertAccesoSitio } from '../sitio.access'
import { SITIO_VIEW } from '../sitio.permissions'
import { configurarSitio, obtenerSitio, obtenerSitioActual } from './sitios.service'
import { configSitioSchema } from './sitios.types'

/**
 * /v1/sitio/sitios — el sitio de RedVida y su configuración.
 *   GET /actual                    el sitio (RedVida tiene uno solo; el panel no lista sitios)
 *   GET /:sitioId                  ídem, por id
 *   PUT /:sitioId                  nombre, contacto, pie y logo (`cms:publish`)
 *   GET /:sitioId/firma-archivos   firma de corta vida para <img>/<a> del panel
 */
export const sitiosRouter = Router()

sitiosRouter.use(verifyToken, requirePermission(...SITIO_VIEW))

sitiosRouter.get(
  '/actual',
  rutaAsync(async (req, res) => {
    responder(res, 200, await obtenerSitioActual(usuario(req)))
  }),
)

sitiosRouter.get(
  '/:sitioId',
  rutaAsync(async (req, res) => {
    responder(res, 200, await obtenerSitio(usuario(req), idDeRuta(req.params.sitioId, 'sitio')))
  }),
)

sitiosRouter.put(
  '/:sitioId',
  rutaAsync(async (req, res) => {
    const sitioId = idDeRuta(req.params.sitioId, 'sitio')
    responder(res, 200, await configurarSitio(req, usuario(req), sitioId, cuerpo(req, configSitioSchema)))
  }),
)

/** Firma de corta vida para ver archivos del sitio con <img>/<a> (ver sitio.firma.ts). */
sitiosRouter.get(
  '/:sitioId/firma-archivos',
  rutaAsync(async (req, res) => {
    const sitioId = idDeRuta(req.params.sitioId, 'sitio')
    await assertAccesoSitio(usuario(req), sitioId, 'ver')
    responder(res, 200, firmarSitio(sitioId))
  }),
)
