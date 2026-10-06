import { Router } from "express"
import rateLimit from "express-rate-limit"

import { environment } from "@/config/environment"
import {
	Responses,
	badRequest,
	callback,
	clientIp,
	conflict,
	created,
	forbidden,
	notFound,
	ok,
	registrarAuditoria,
} from "@/core"
import { donadorDeSesion, requirePermission, verifyDonador, verifyToken } from "@/middlewares"
import controller from "./consentimiento.controller"
import { validateAceptarConsentimiento } from "./consentimiento.validation"
import consentimientoService from "./services/consentimiento.service"
import * as documentos from "./services/documento.service"

const router = Router()

const limitePublico = rateLimit({
	windowMs: environment.rateLimit.windowMs,
	limit: environment.rateLimit.publicMax,
	standardHeaders: "draft-7",
	legacyHeaders: false,
	skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
	message: {
		label: "Too Many Requests",
		message: "Demasiadas solicitudes desde esta conexión. Intente de nuevo más tarde",
		status: 429,
		data: null,
	},
})

/** Documento vigente + su hash. El cliente devuelve ese hash al firmar. */
router.get("/vigente", (request, response) =>
	callback({ request, response, callback: controller.vigenteHttp }),
)

router.post("/aceptar", limitePublico, verifyDonador, donadorDeSesion, validateAceptarConsentimiento, (request, response) =>
	callback({ request, response, callback: controller.aceptarHttp }),
)

/**
 * Administración del texto del consentimiento (panel de contenido).
 * Leer: `cms:read`. Publicar una versión nueva: `cms:publish`. Siempre crea
 * una versión; nunca modifica una ya publicada.
 * **Van antes de `/:donadorId`** para que `admin` no se tome por un id.
 */
router.get("/admin/versiones", verifyToken, requirePermission("cms:read"), (request, response) =>
	callback({ request, response, callback: async () => ok(await documentos.listarVersiones()) }),
)

router.get("/admin/versiones/:version", verifyToken, requirePermission("cms:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await documentos.obtenerVersion(String(req.params.version)))
			} catch (error) {
				if (error instanceof Error && error.message === "Consent version not found")
					return notFound("La versión del consentimiento no existe")
				throw error
			}
		},
	}),
)

router.post("/admin/versiones", verifyToken, requirePermission("cms:publish"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				const nueva = await documentos.publicarVersion(req.body?.contenido)
				await registrarAuditoria({
					usuario: req.auth,
					accion: "publicar_consentimiento",
					entidad: "rv_consentimiento_documento",
					entidadId: nueva.id,
					datosDespues: { version: nueva.version, hash: nueva.hash_contenido },
					ip: clientIp(req),
					ruta: req.originalUrl,
					metodoHttp: req.method,
				})
				return created(nueva)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				if (mensaje === "Consent too short") return badRequest("El documento no puede estar vacío ni ser tan corto")
				if (mensaje === "Consent too long") return badRequest("El documento es demasiado largo")
				if (mensaje === "Consent unchanged")
					return conflict("El texto es idéntico al consentimiento vigente: no hay nada que publicar")
				throw error
			}
		},
	}),
)

router.get("/:donadorId", verifyDonador, (request, response) =>
	callback({
		request,
		response,
		// Solo el titular ve su propio historial.
		callback: (req) =>
			Number(req.params.donadorId) === req.donador!.id
				? controller.historialHttp(req)
				: Promise.resolve(forbidden("No puede consultar el historial de otra persona")),
	}),
)

/**
 * Descarga de la constancia.
 *
 * No pasa por `callback()` porque devuelve binario y no el shape JSON de la
 * API. Verifica el hash del archivo antes de entregarlo: si el PDF en disco
 * fue alterado, no se sirve — una constancia manipulada es peor que ninguna.
 */
router.get("/constancia/:id", verifyDonador, async (request, response) => {
	try {
		const { bytes, nombre } = await consentimientoService.obtenerConstancia(String(request.params.id), request.donador!.id)
		response.setHeader("Content-Type", "application/pdf")
		response.setHeader("Content-Disposition", `attachment; filename="${nombre}"`)
		response.send(bytes)
	} catch (error) {
		const mensaje = error instanceof Error ? error.message : ""
		const status = mensaje === "Constancia integrity failed" ? 409 : 404
		console.warn(`[audit] ${new Date().toISOString()} GET ${request.originalUrl} -> ${status}`)
		response.status(status).send(
			new Responses({
				status,
				message:
					status === 409
						? "El archivo de la constancia no coincide con su registro de integridad"
						: "No se encontró la constancia solicitada",
			}).getResponse(),
		)
	}
})

export default router
