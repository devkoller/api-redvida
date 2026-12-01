import { Router } from "express"

import { requirePermission, verifyToken } from "@/middlewares"
import { idDeRuta, responder, rutaAsync, SitioError } from "../sitio.errors"
import { cuerpo, erroresPorCampo, usuario } from "../sitio.http"
import { SITIO_EDITAR, SITIO_PUBLICAR, SITIO_VIEW } from "../sitio.permissions"
import {
	activarNoticia,
	crearNoticia,
	crearNoticiaSchema,
	desactivarNoticia,
	filtrosNoticiasSchema,
	listarNoticias,
} from "./noticias.service"

/**
 * Administrador de noticias.
 *   GET  /sitios/:sitioId/noticias        listado con filtros y vistas
 *   POST /sitios/:sitioId/noticias        nueva noticia (genera su página en «Noticias»)
 *   POST /noticias/:id/activar            publicar el borrador vigente (`cms:publish`)
 *   POST /noticias/:id/desactivar         despublicar (`cms:publish`)
 * Editar el contenido y eliminar usan las rutas de páginas (`/paginas/:id/...`).
 */
export const noticiasRouter = Router()

const ver = [verifyToken, requirePermission(...SITIO_VIEW)]

noticiasRouter.get(
	"/sitios/:sitioId/noticias",
	...ver,
	rutaAsync(async (req, res) => {
		const f = filtrosNoticiasSchema.safeParse(req.query)
		if (!f.success) throw new SitioError("Filtros inválidos.", 400, erroresPorCampo(f.error))
		responder(res, 200, await listarNoticias(usuario(req), idDeRuta(req.params.sitioId, "sitio"), f.data))
	}),
)

noticiasRouter.post(
	"/sitios/:sitioId/noticias",
	...ver,
	requirePermission(...SITIO_EDITAR),
	rutaAsync(async (req, res) => {
		const sitioId = idDeRuta(req.params.sitioId, "sitio")
		responder(res, 201, await crearNoticia(usuario(req), sitioId, cuerpo(req, crearNoticiaSchema)))
	}),
)

noticiasRouter.post(
	"/noticias/:paginaId/activar",
	...ver,
	requirePermission(...SITIO_PUBLICAR),
	rutaAsync(async (req, res) => {
		responder(res, 200, { estado: await activarNoticia(req, usuario(req), idDeRuta(req.params.paginaId, "noticia")) })
	}),
)

noticiasRouter.post(
	"/noticias/:paginaId/desactivar",
	...ver,
	requirePermission(...SITIO_PUBLICAR),
	rutaAsync(async (req, res) => {
		responder(res, 200, { estado: await desactivarNoticia(req, usuario(req), idDeRuta(req.params.paginaId, "noticia")) })
	}),
)
