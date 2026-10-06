import { createHash } from "crypto"
import { Router } from "express"

import {
	badRequest,
	callback,
	conflict,
	created,
	forbidden,
	notFound,
	ok,
	parsePagination,
} from "@/core"
import cmsService from "./services/cms.service"
import mediaService from "./services/media.service"
import { TIPOS_BLOQUE } from "./services/bloques.schema"
import { requirePermission, verifyToken } from "@/middlewares"

const router = Router()

// Todo el módulo exige sesión. Cada ruta añade su permiso concreto.
router.use(verifyToken)

/**
 * Administración de contenido.
 *
 * El bloque de tipo `html` exige además el permiso `cms:html`, que solo tiene
 * el rol `admin`: permite marcado arbitrario y es el vector de XSS más directo
 * del CMS, aunque su contenido también se sanitice al guardar.
 */
const permisosDe = (req: any): string[] => req.auth?.permisos ?? []

const manejarError = (error: unknown) => {
	const mensaje = error instanceof Error ? error.message : ""
	const errores = (error as { errores?: unknown }).errores

	switch (mensaje) {
		case "Pagina not found":
			return notFound("No existe la página indicada")
		case "Pagina not published":
			return notFound("Esta página aún no tiene contenido publicado")
		case "Pagina not editable":
			return forbidden(
				"Esta página no es editable desde el CMS: su contenido tiene efectos legales y requiere revisión jurídica",
			)
		case "Bloque not found":
			return notFound("No existe el bloque indicado")
		case "Version not found":
			return notFound("No existe la versión indicada")
		case "Version empty":
			return badRequest("La versión seleccionada no contiene bloques")
		case "No blocks to publish":
			return badRequest("La página no tiene bloques visibles que publicar")
		case "Block type restricted":
			return forbidden("El bloque de tipo HTML libre está restringido al rol administrador")
		case "Invalid block content":
			return badRequest("El contenido del bloque no es válido", errores)
		default:
			return null
	}
}

// -----------------------------------------------------------------------------
// Páginas y bloques
// -----------------------------------------------------------------------------

router.get("/paginas", requirePermission("cms:read"), (request, response) =>
	callback({ request, response, callback: async () => ok(await cmsService.listarPaginas()) }),
)

router.get("/paginas/:id/bloques", requirePermission("cms:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await cmsService.obtenerBorrador(Number(req.params.id)))
			} catch (error) {
				const manejado = manejarError(error)
				if (manejado) return manejado
				throw error
			}
		},
	}),
)

router.post("/paginas/:id/bloques", requirePermission("cms:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const tipo = String(req.body?.tipo || "")
			if (!TIPOS_BLOQUE.includes(tipo as never)) {
				return badRequest(`Tipo de bloque no admitido. Válidos: ${TIPOS_BLOQUE.join(", ")}`)
			}

			try {
				return created(
					await cmsService.crearBloque({
						paginaId: Number(req.params.id),
						tipo,
						contenido: req.body?.contenido,
						usuarioId: req.auth?.id ?? null,
						permisos: permisosDe(req),
					}),
				)
			} catch (error) {
				const manejado = manejarError(error)
				if (manejado) return manejado
				throw error
			}
		},
	}),
)

router.patch("/bloques/:bloqueId", requirePermission("cms:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(
					await cmsService.actualizarBloque({
						bloqueId: Number(req.params.bloqueId),
						contenido: req.body?.contenido,
						visible: req.body?.visible,
						usuarioId: req.auth?.id ?? null,
						permisos: permisosDe(req),
					}),
				)
			} catch (error) {
				const manejado = manejarError(error)
				if (manejado) return manejado
				throw error
			}
		},
	}),
)

router.delete("/bloques/:bloqueId", requirePermission("cms:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await cmsService.eliminarBloque(Number(req.params.bloqueId)))
			} catch (error) {
				const manejado = manejarError(error)
				if (manejado) return manejado
				throw error
			}
		},
	}),
)

router.patch("/paginas/:id/orden", requirePermission("cms:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const orden = req.body?.orden
			if (!Array.isArray(orden) || orden.some((id) => !Number.isInteger(id))) {
				return badRequest("Debe enviar 'orden' como un arreglo de identificadores de bloque")
			}
			return ok(await cmsService.reordenarBloques(Number(req.params.id), orden))
		},
	}),
)

// -----------------------------------------------------------------------------
// Publicación y versiones
// -----------------------------------------------------------------------------

router.post("/paginas/:id/publicar", requirePermission("cms:publish"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return created(
					await cmsService.publicar({
						paginaId: Number(req.params.id),
						usuarioId: req.auth?.id ?? null,
						comentario: req.body?.comentario ?? null,
					}),
				)
			} catch (error) {
				const manejado = manejarError(error)
				if (manejado) return manejado
				throw error
			}
		},
	}),
)

router.get("/paginas/:id/versiones", requirePermission("cms:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => ok(await cmsService.listarVersiones(Number(req.params.id))),
	}),
)

router.post("/paginas/:id/revertir/:versionId", requirePermission("cms:publish"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return created(
					await cmsService.revertir({
						paginaId: Number(req.params.id),
						versionId: Number(req.params.versionId),
						usuarioId: req.auth?.id ?? null,
					}),
				)
			} catch (error) {
				const manejado = manejarError(error)
				if (manejado) return manejado
				throw error
			}
		},
	}),
)

// -----------------------------------------------------------------------------
// Biblioteca de medios
// -----------------------------------------------------------------------------

router.get("/media", requirePermission("cms:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { page, limit } = parsePagination(req.query)
			const { medios, total } = await mediaService.listar({ page, limit })
			return ok(medios, { page, limit, total, paginas: Math.ceil(total / limit) })
		},
	}),
)

router.post("/media", requirePermission("cms:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const subido = (req as any).files?.archivo
			if (!subido) return badRequest("Debe adjuntar un archivo en el campo 'archivo'")
			const archivo = Array.isArray(subido) ? subido[0] : subido

			try {
				const resultado = await mediaService.subir({
					archivo,
					textoAlt: String(req.body?.texto_alt || ""),
					usuarioId: req.auth?.id ?? null,
					permisos: permisosDe(req),
				})
				return resultado.duplicado ? ok(resultado) : created(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Alt text required":
						return badRequest(
							"El texto alternativo es obligatorio y debe tener al menos 3 caracteres. Describe la imagen para quien no puede verla; sin él el sitio pierde la conformidad de accesibilidad",
						)
					case "File too large":
						return badRequest("El archivo excede el tamaño máximo de 8 MB")
					case "File empty":
						return badRequest("El archivo está vacío")
					case "File type not allowed":
						return badRequest(
							"El archivo no es una imagen admitida. Se aceptan JPG, PNG, WebP, AVIF y SVG. El tipo se determina por el contenido real del archivo, no por su extensión",
						)
					case "SVG restricted":
						return forbidden(
							"La subida de SVG está restringida al rol administrador: un SVG puede contener código ejecutable",
						)
					default:
						throw error
				}
			}
		},
	}),
)

router.delete("/media/:id", requirePermission("cms:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await mediaService.eliminar(Number(req.params.id), req.auth?.id ?? null))
			} catch (error) {
				if (error instanceof Error && error.message === "Media not found") {
					return notFound("No existe el medio indicado")
				}
				throw error
			}
		},
	}),
)

export default router

// -----------------------------------------------------------------------------
// Ruta pública del contenido
// -----------------------------------------------------------------------------

export const contenidoPublicoRouter = Router()

/**
 * Contenido publicado de una página. **Pública y cacheable.**
 *
 * Devuelve `ETag` calculado sobre el cuerpo: mientras no se publique una
 * versión nueva, el navegador recibe 304 y no se transfiere nada. Publicar
 * cambia el snapshot y por tanto el ETag, así que la invalidación es
 * automática y no hay que purgar ninguna caché a mano.
 */
contenidoPublicoRouter.get("/:slug", async (request, response) => {
	try {
		const contenido = await cmsService.obtenerPublicada(String(request.params.slug))
		const cuerpo = { label: "OK", message: "", status: 200, data: contenido, cause: null, name: "" }

		const etag = `"${createHash("sha1").update(JSON.stringify(cuerpo)).digest("hex")}"`
		response.setHeader("ETag", etag)
		response.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")

		if (request.headers["if-none-match"] === etag) {
			response.status(304).end()
			return
		}

		console.log(
			`[audit] ${new Date().toISOString()} GET ${request.originalUrl} -> 200 (contenido v${contenido.version})`,
		)
		response.status(200).send(cuerpo)
	} catch (error) {
		const mensaje = error instanceof Error ? error.message : ""
		const status = mensaje === "Pagina not found" || mensaje === "Pagina not published" ? 404 : 500
		console.warn(`[audit] ${new Date().toISOString()} GET ${request.originalUrl} -> ${status}`)
		response.status(status).send({
			label: status === 404 ? "Not Found" : "Internal Server Error",
			message:
				status === 404
					? "Esta página aún no tiene contenido publicado"
					: "Ocurrió un error al obtener el contenido",
			status,
			data: null,
		})
	}
})
