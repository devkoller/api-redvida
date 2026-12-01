import { Router } from "express"
import { z } from "zod/v3"

import { requirePermission, verifyToken } from "@/middlewares"
import { idDeRuta, responder, rutaAsync, SitioError } from "../sitio.errors"
import { cuerpo, erroresPorCampo, usuario } from "../sitio.http"
import { SITIO_EDITAR, SITIO_PUBLICAR, SITIO_VIEW } from "../sitio.permissions"
import {
	buscarDoi,
	cambiarVisible,
	eliminarPublicacion,
	filtrosPublicacionesSchema,
	guardarPublicacion,
	listarPublicaciones,
	obtenerPublicacion,
	publicacionSchema,
} from "./publicaciones.service"

/**
 * Publicaciones del equipo (pestaña «Publicaciones»).
 *   GET    /sitios/:sitioId/publicaciones           listado (q, miembro, visible)
 *   POST   /sitios/:sitioId/publicaciones           alta
 *   GET    /sitios/:sitioId/publicaciones/doi?doi=  autocompletar desde Crossref
 *   GET|PUT|DELETE /sitios/:sitioId/publicaciones/:id
 *   PUT    /sitios/:sitioId/publicaciones/:id/visible  { visible }   (`cms:publish`)
 */
export const publicacionesRouter = Router()

const ver = [verifyToken, requirePermission(...SITIO_VIEW)]
const editar = [...ver, requirePermission(...SITIO_EDITAR)]
const base = "/sitios/:sitioId/publicaciones"
const sitio = (v: unknown) => idDeRuta(v, "sitio")

publicacionesRouter.get(
	base,
	...ver,
	rutaAsync(async (req, res) => {
		const f = filtrosPublicacionesSchema.safeParse(req.query)
		if (!f.success) throw new SitioError("Filtros inválidos.", 400, erroresPorCampo(f.error))
		responder(res, 200, await listarPublicaciones(usuario(req), sitio(req.params.sitioId), f.data))
	}),
)

publicacionesRouter.get(
	`${base}/doi`,
	...editar,
	rutaAsync(async (req, res) => {
		responder(res, 200, await buscarDoi(usuario(req), sitio(req.params.sitioId), String(req.query.doi ?? "")))
	}),
)

publicacionesRouter.post(
	base,
	...editar,
	rutaAsync(async (req, res) => {
		responder(res, 201, await guardarPublicacion(req, usuario(req), sitio(req.params.sitioId), null, cuerpo(req, publicacionSchema)))
	}),
)

publicacionesRouter.get(
	`${base}/:id`,
	...ver,
	rutaAsync(async (req, res) => {
		responder(res, 200, await obtenerPublicacion(usuario(req), sitio(req.params.sitioId), idDeRuta(req.params.id, "publicación")))
	}),
)

publicacionesRouter.put(
	`${base}/:id`,
	...editar,
	rutaAsync(async (req, res) => {
		const id = idDeRuta(req.params.id, "publicación")
		responder(res, 200, await guardarPublicacion(req, usuario(req), sitio(req.params.sitioId), id, cuerpo(req, publicacionSchema)))
	}),
)

publicacionesRouter.put(
	`${base}/:id/visible`,
	...ver,
	requirePermission(...SITIO_PUBLICAR),
	rutaAsync(async (req, res) => {
		const { visible } = cuerpo(req, z.object({ visible: z.boolean() }))
		responder(res, 200, await cambiarVisible(req, usuario(req), sitio(req.params.sitioId), idDeRuta(req.params.id, "publicación"), visible))
	}),
)

publicacionesRouter.delete(
	`${base}/:id`,
	...editar,
	rutaAsync(async (req, res) => {
		await eliminarPublicacion(req, usuario(req), sitio(req.params.sitioId), idDeRuta(req.params.id, "publicación"))
		responder(res, 200, { ok: true })
	}),
)
