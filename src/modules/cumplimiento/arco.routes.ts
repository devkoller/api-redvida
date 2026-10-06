import { Router } from "express"
import rateLimit from "express-rate-limit"

import { environment } from "@/config/environment"
import { badRequest, callback, clientIp, created, notFound, ok, userAgent } from "@/core"
import { honeypot, requirePermission, verifyToken } from "@/middlewares"
import type { EstatusArco, TipoArco } from "./models/RV_SOLICITUD_ARCO"
import arcoService, { CATALOGO_DERECHOS, TIPOS_ARCO } from "./services/arco.service"

const router = Router()

/**
 * Rate limit de la superficie pública de ARCO.
 *
 * Más estrecho que el de donadores: cada solicitud dispara un correo al
 * domicilio que se escriba en el formulario, así que sin límite sería un
 * amplificador para bombardear a un tercero. Diez por ventana es holgado para
 * una persona y estrecho para un bot.
 */
const limiteSolicitud = rateLimit({
	windowMs: environment.rateLimit.windowMs,
	limit: 10,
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

/**
 * Límite de la consulta por folio.
 *
 * El folio tiene 8 caracteres de un alfabeto de 31 — unas 8.5×10¹¹
 * combinaciones—, así que adivinarlo por fuerza bruta ya es inviable; el
 * límite está para que ni siquiera valga la pena intentarlo.
 */
const limiteConsulta = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 30,
	standardHeaders: "draft-7",
	legacyHeaders: false,
	skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
	message: {
		label: "Too Many Requests",
		message: "Demasiadas consultas desde esta conexión. Intente de nuevo más tarde",
		status: 429,
		data: null,
	},
})

/** Catálogo de derechos en lenguaje llano. Lo consume el formulario público. */
router.get("/derechos", (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(CATALOGO_DERECHOS),
	}),
)

/**
 * Alta pública de una solicitud.
 *
 * Recibir no es resolver: esto crea un expediente con folio y plazo, y no toca
 * un solo dato del padrón. La revocación efectiva exige `arco:resolve`.
 */
router.post("/solicitud", limiteSolicitud, honeypot, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const cuerpo = req.body ?? {}
			const errores: { campo: string; mensaje: string }[] = []

			const tipo = String(cuerpo.tipo || "").trim() as TipoArco
			if (!TIPOS_ARCO.includes(tipo)) {
				errores.push({ campo: "tipo", mensaje: "Seleccione el derecho que desea ejercer" })
			}

			const nombre = String(cuerpo.solicitante_nombre || "").trim()
			if (nombre.length < 3) {
				errores.push({ campo: "solicitante_nombre", mensaje: "Indique su nombre completo" })
			}

			const email = String(cuerpo.solicitante_email || "").trim()
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
				errores.push({
					campo: "solicitante_email",
					mensaje: "Indique un correo electrónico válido: ahí le enviaremos su folio",
				})
			}

			const descripcion = String(cuerpo.descripcion || "").trim()
			if (descripcion.length < 10) {
				errores.push({
					campo: "descripcion",
					mensaje: "Describa su solicitud con al menos 10 caracteres",
				})
			}

			if (errores.length) {
				return badRequest("Revise los datos de su solicitud", errores)
			}

			return created(
				await arcoService.crearSolicitud({
					tipo,
					solicitanteNombre: nombre,
					solicitanteEmail: email,
					solicitanteTelefono: cuerpo.solicitante_telefono ?? null,
					descripcion,
					codigoRegistro: cuerpo.codigo_registro ?? null,
					ip: clientIp(req),
					userAgent: userAgent(req),
				}),
			)
		},
	}),
)

/** Consulta pública del estado por folio. */
router.get("/solicitud/:folio", limiteConsulta, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await arcoService.consultarPorFolio(String(req.params.folio)))
			} catch (error) {
				if (error instanceof Error && error.message === "Request not found") {
					return notFound("No encontramos ninguna solicitud con ese folio")
				}
				throw error
			}
		},
	}),
)

// ---------------------------------------------------------------------------
// Bandeja administrativa
// ---------------------------------------------------------------------------

router.get("/", verifyToken, requirePermission("arco:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) =>
			ok(
				await arcoService.listarSolicitudes({
					estatus: (req.query.estatus as EstatusArco) || undefined,
					tipo: (req.query.tipo as TipoArco) || undefined,
					soloAbiertas: req.query.abiertas !== "false",
					pagina: Number(req.query.pagina) || 1,
					porPagina: Number(req.query.por_pagina) || 25,
				}),
			),
	}),
)

/** Conteo por semáforo. Alimenta la alerta del tablero. */
router.get("/resumen", verifyToken, requirePermission("arco:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(await arcoService.resumenBandeja()),
	}),
)

router.patch("/:id", verifyToken, requirePermission("arco:resolve"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const estatus = String(req.body?.estatus || "").trim() as EstatusArco

			try {
				return ok(
					await arcoService.resolverSolicitud({
						solicitudId: String(req.params.id),
						estatus,
						respuesta: req.body?.respuesta ?? null,
						codigoRegistro: req.body?.codigo_registro ?? null,
						usuarioId: req.auth!.id,
						usuarioNombre: req.auth!.nombre,
						ip: clientIp(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Request not found":
						return notFound("La solicitud no existe")
					case "Request already closed":
						return badRequest(
							"Esta solicitud ya fue cerrada. Para corregir una resolución debe registrarse una solicitud nueva",
						)
					case "Response required":
						return badRequest("Para cerrar una solicitud debe redactar la respuesta al titular")
					case "Donor not found":
						return badRequest("No existe ningún donador con ese código de registro")
					default:
						throw error
				}
			}
		},
	}),
)

/**
 * Procesa la revocación del consentimiento.
 *
 * Separado de `PATCH /:id` a propósito: cerrar una solicitud de acceso y dar de
 * baja a un donador no pueden compartir endpoint. Este tiene efectos
 * irreversibles sobre el padrón y merece una llamada explícita.
 */
router.post("/:id/revocar", verifyToken, requirePermission("arco:resolve"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const alcance = String(req.body?.alcance || "total")
			if (alcance !== "total" && alcance !== "solo_contacto") {
				return badRequest("El alcance debe ser 'total' o 'solo_contacto'")
			}

			try {
				return ok(
					await arcoService.procesarRevocacion({
						solicitudId: String(req.params.id),
						alcance,
						motivo: req.body?.motivo ?? null,
						usuarioId: req.auth!.id,
						usuarioNombre: req.auth!.nombre,
						ip: clientIp(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Request not found":
						return notFound("La solicitud no existe")
					case "Request not linked":
						return badRequest(
							"La solicitud no está vinculada a ningún expediente. Acredite la identidad del titular y vincúlela con su código de registro antes de revocar",
						)
					case "Already revoked":
						return badRequest(
							"Esta solicitud ya fue revocada. El donador está fuera de las búsquedas desde entonces",
						)
					case "Donor not found":
						return notFound("El expediente vinculado ya no existe")
					default:
						throw error
				}
			}
		},
	}),
)

export default router
