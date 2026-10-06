import { Router } from "express"

import { badRequest, callback, clientIp, conflict, created, notFound, ok, registrarAuditoria } from "@/core"
import avisoPrivacidadService from "./services/aviso-privacidad.service"
import { requirePermission, verifyToken } from "@/middlewares"
import { calcularFechaLimiteArco, resumenCumplimiento } from "./services/config-cumplimiento.service"
import retencionService from "./services/retencion.service"

const router = Router()

/**
 * Aviso de privacidad vigente.
 *
 * Público. Se revalida siempre (`no-cache`): cambia poco, pero cuando cambia
 * debe verse de inmediato.
 */
router.get("/aviso-privacidad", (request, response) => {
	// `no-cache`: el navegador puede guardarlo pero debe revalidar. Un documento
	// legal recién publicado no puede seguir viéndose como el anterior 5 minutos.
	response.setHeader("Cache-Control", "no-cache")
	return callback({
		request,
		response,
		callback: async () => ok(await avisoPrivacidadService.obtenerVigente()),
	})
})

/**
 * Historial del aviso de privacidad y publicación de versiones nuevas.
 *
 * Es el único camino para cambiar el aviso desde el panel, y siempre crea una
 * versión nueva: ver `publicarVersion`. Leer exige `cms:read`; publicar,
 * `cms:publish`, el mismo permiso que publicar una página del sitio.
 */
router.get("/aviso-privacidad/versiones", verifyToken, requirePermission("cms:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(await avisoPrivacidadService.listarVersiones()),
	}),
)

router.get(
	"/aviso-privacidad/versiones/:version",
	verifyToken,
	requirePermission("cms:read"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				try {
					return ok(await avisoPrivacidadService.obtenerVersion(String(req.params.version)))
				} catch (error) {
					if (error instanceof Error && error.message === "Privacy notice version not found") {
						return notFound("La versión del aviso no existe")
					}
					throw error
				}
			},
		}),
)

router.post(
	"/aviso-privacidad/versiones",
	verifyToken,
	requirePermission("cms:publish"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				try {
					const nueva = await avisoPrivacidadService.publicarVersion(req.body?.contenido)
					await registrarAuditoria({
						usuario: req.auth,
						accion: "publicar_aviso_privacidad",
						entidad: "rv_aviso_privacidad",
						entidadId: nueva.id,
						datosDespues: { version: nueva.version, hash: nueva.hash_contenido },
						ip: clientIp(req),
						ruta: req.originalUrl,
						metodoHttp: req.method,
					})
					return created(nueva)
				} catch (error) {
					const mensaje = error instanceof Error ? error.message : ""
					if (mensaje === "Privacy notice too short")
						return badRequest("El aviso no puede estar vacío ni ser tan corto")
					if (mensaje === "Privacy notice too long") return badRequest("El aviso es demasiado largo")
					if (mensaje === "Privacy notice unchanged")
						return conflict("El texto es idéntico al aviso vigente: no hay nada que publicar")
					throw error
				}
			},
		}),
)

/**
 * Estado del cumplimiento normativo.
 *
 * Reporta qué decisiones institucionales siguen pendientes y si el registro
 * puede abrirse al público. Es la traducción a datos de `BLOQUEANTES.md`.
 *
 * No expone datos personales, pero sí el estado interno del proyecto, así que
 * exige sesión.
 */
router.get("/estado", verifyToken, requirePermission("admin:audit", "cms:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(await resumenCumplimiento()),
	}),
)

/** Fecha límite que correspondería a una solicitud ARCO recibida hoy. */
router.get("/plazo-arco", (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(await calcularFechaLimiteArco()),
	}),
)

// ---------------------------------------------------------------------------
// Retención y ciclo de vida del dato (RV-8.8)
// ---------------------------------------------------------------------------
// Exige `admin:audit`: decidir qué datos se conservan y cuáles se suprimen es
// una facultad de cumplimiento, no de operación del padrón.

router.get("/retencion/politicas", verifyToken, requirePermission("admin:audit"), (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(await retencionService.listarPoliticas()),
	}),
)

/** Simulación. No modifica nada y es requisito para poder aplicar. */
router.post(
	"/retencion/politicas/:id/simular",
	verifyToken,
	requirePermission("admin:audit"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				try {
					return ok(
						await retencionService.simular(Number(req.params.id), {
							usuarioId: req.auth!.id,
							usuarioNombre: req.auth!.nombre,
							ip: clientIp(req),
						}),
					)
				} catch (error) {
					if (error instanceof Error && error.message === "Policy not found") {
						return notFound("La política no existe")
					}
					throw error
				}
			},
		}),
)

/**
 * Ejecución real, siempre referida a una simulación.
 *
 * El identificador de la simulación no es un formalismo: es lo que ata la
 * operación a un conjunto de registros ya revisado por una persona.
 */
router.post(
	"/retencion/aplicar",
	verifyToken,
	requirePermission("admin:audit"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				const simulacionId = Number(req.body?.simulacion_id)
				if (!simulacionId) {
					return badRequest(
						"Debe indicar la simulación que respalda esta ejecución. Simule primero y revise el resultado",
					)
				}

				try {
					return ok(
						await retencionService.aplicar(simulacionId, {
							usuarioId: req.auth!.id,
							usuarioNombre: req.auth!.nombre,
							ip: clientIp(req),
						}),
					)
				} catch (error) {
					const mensaje = error instanceof Error ? error.message : ""
					const detalle = (error as { detalle?: unknown }).detalle

					switch (mensaje) {
						case "Simulation not found":
							return notFound("La simulación indicada no existe")
						case "Not a simulation":
							return badRequest("El identificador corresponde a una ejecución real, no a una simulación")
						case "Policy inactive":
							return badRequest("La política está desactivada")
						case "Legal basis pending":
							return badRequest(
								"Esta política no se puede aplicar mientras su fundamento legal siga por definir. Consúltelo con el área jurídica",
							)
						case "Set changed":
							return {
								status: 409,
								message:
									"Los registros afectados cambiaron desde la simulación. Simule de nuevo y revise el resultado antes de aplicar",
								data: null,
								cause: detalle,
							}
						case "Nothing to apply":
							return badRequest("Ya no hay registros que aplicar")
						default:
							throw error
					}
				}
			},
		}),
)

router.get("/retencion/historial", verifyToken, requirePermission("admin:audit"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) =>
			ok(await retencionService.historial(Number(req.query.politica_id) || undefined)),
	}),
)

export default router
