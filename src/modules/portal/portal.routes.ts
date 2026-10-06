import { Router } from "express"
import rateLimit from "express-rate-limit"

import { environment } from "@/config/environment"
import { Responses, badRequest, callback, clientIp, conflict, created, forbidden, notFound, ok, registrarAuditoria, unauthorized, userAgent } from "@/core"
import { donadorDeSesion, honeypot, verifyDonador } from "@/middlewares"
import donadoresController from "@/modules/donadores/donadores.controller"
import { validateEligibility } from "@/modules/donadores/donadores.validation"
import portal from "./portal.service"

const router = Router()

const limite = (max: number) =>
	rateLimit({
		windowMs: environment.rateLimit.windowMs,
		limit: max,
		standardHeaders: "draft-7",
		legacyHeaders: false,
		skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
		message: { label: "Too Many Requests", message: "Demasiadas solicitudes. Intente de nuevo más tarde", status: 429, data: null },
	})

const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

const errorCita = (error: unknown) => {
	const m = error instanceof Error ? error.message : ""
	if (m === "Horario unavailable") return conflict("Ese horario ya no está disponible")
	if (m === "Invalid slot") return badRequest("Elija un día hábil futuro, de lunes a viernes, dentro del horario de atención")
	if (m === "Donador not eligible") return badRequest("Debe contestar el cuestionario de elegibilidad y resultar apto para agendar")
	if (m === "Donador not found") return notFound("No encontramos su registro")
	if (m === "Not found") return notFound("No tiene una cita programada")
	throw error
}

// --- Inicio de sesión por OTP -------------------------------------------------

router.post("/otp", limite(environment.rateLimit.publicMax), honeypot, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const email = String(req.body?.email ?? "").trim()
			if (!RE_EMAIL.test(email)) return badRequest("Escriba un correo electrónico válido")
			await portal.solicitarOtp(email, clientIp(req))
			// Misma respuesta exista o no el correo.
			return ok({ mensaje: "Si el correo está registrado, le enviamos un código", expira_en_minutos: 10 })
		},
	}),
)

router.post("/sesion", limite(environment.rateLimit.publicMax * 3), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const email = String(req.body?.email ?? "").trim()
			const otp = String(req.body?.otp ?? "").trim()
			if (!RE_EMAIL.test(email) || !/^\d{6}$/.test(otp)) return badRequest("Escriba su correo y el código de 6 dígitos")
			try {
				return ok(await portal.iniciarSesion(email, otp))
			} catch (error) {
				switch (error instanceof Error ? error.message : "") {
					case "OTP invalid":
						return unauthorized("El código no es correcto")
					case "OTP attempts exceeded":
						return unauthorized("Demasiados intentos. Solicite un código nuevo")
					case "OTP expired or not found":
					case "Donador not found":
						return unauthorized("El código venció o no existe. Solicite uno nuevo")
					default:
						throw error
				}
			}
		},
	}),
)

// --- Sesión iniciada -----------------------------------------------------------

router.use(verifyDonador, limite(environment.rateLimit.publicMax * 3))

router.get("/me", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await portal.resumen(req.donador!.id))
			} catch (e) {
				return errorCita(e)
			}
		},
	}),
)

// El cuestionario ya es público (`GET /donadores/elegibilidad/cuestionario`).
// Aquí el donador sale del token: nunca se acepta un `donador_id` del cliente.
router.post(
	"/elegibilidad",
	donadorDeSesion,
	validateEligibility,
	(request, response) =>
		callback({ request, response, callback: (req) => donadoresController.evaluarElegibilidadHttp(req) }),
)

router.put("/cita", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				const cita = await portal.agendar(req.donador!.id, String(req.body?.fecha ?? ""), String(req.body?.hora ?? ""))
				await registrarAuditoria({ accion: "portal_agendar_cita", entidad: "rv_cita", entidadId: req.donador!.id, datosDespues: { fecha: cita?.fecha, hora: cita?.hora }, ip: clientIp(req), userAgent: userAgent(req), ruta: req.originalUrl, metodoHttp: req.method })
				return created(cita)
			} catch (e) {
				return errorCita(e)
			}
		},
	}),
)

router.delete("/cita", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				const r = await portal.cancelarCita(req.donador!.id)
				await registrarAuditoria({ accion: "portal_cancelar_cita", entidad: "rv_cita", entidadId: req.donador!.id, ip: clientIp(req), userAgent: userAgent(req), ruta: req.originalUrl, metodoHttp: req.method })
				return ok(r)
			} catch (e) {
				return errorCita(e)
			}
		},
	}),
)

/** PDF binario: no pasa por `callback()` porque no devuelve el JSON de la API. */
router.get("/cita/comprobante", async (request, response) => {
	try {
		const { bytes, nombre } = await portal.comprobante(request.donador!.id)
		response.setHeader("Content-Type", "application/pdf")
		response.setHeader("Content-Disposition", `attachment; filename="${nombre}"`)
		response.setHeader("Cache-Control", "no-store")
		response.send(Buffer.from(bytes))
	} catch (error) {
		const sinCita = error instanceof Error && (error.message === "Not found" || error.message === "Donador not found")
		response.status(sinCita ? 404 : 500).send(new Responses({ status: sinCita ? 404 : 500, message: sinCita ? "No tiene una cita programada" : "No fue posible generar el comprobante" }).getResponse())
	}
})

router.post("/baja", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				const r = await portal.solicitarBaja(req.donador!.id, String(req.body?.motivo ?? "").slice(0, 1000), clientIp(req), userAgent(req))
				return created(r)
			} catch (error) {
				if (error instanceof Error && error.message === "Already requested") return conflict("Ya tiene una solicitud de baja en trámite")
				if (error instanceof Error && error.message === "Donador not found") return forbidden("No encontramos su registro")
				throw error
			}
		},
	}),
)

export default router
