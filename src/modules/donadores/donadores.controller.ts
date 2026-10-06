import { badRequest, clientIp, conflict, created, forbidden, notFound, ok, registrarAuditoria, userAgent } from "@/core"
import { emitirSesionDonador } from "@/middlewares"
import { ControllerInput, ControllerResult } from "@/types/controller"

import donadoresService, { OTP_MAX_INTENTOS } from "./services/donadores.service"
import { obtenerCuestionario } from "./services/elegibilidad-catalogo.service"

/**
 * Controller de donadores.
 *
 * No conoce Express ni Sequelize. Su trabajo es **traducir**: el servicio lanza
 * `Error("Email already registered")` y aquí sale un 409 con un texto que una
 * persona puede leer y accionar.
 *
 * Que la traducción esté centralizada evita el patrón de filtrar mensajes
 * técnicos hacia el cliente, que además de confuso filtra detalles internos.
 */
class DonadoresController {
	constructor() {
		this.create = this.create.bind(this)
		this.createHttp = this.createHttp.bind(this)
		this.requestOtp = this.requestOtp.bind(this)
		this.requestOtpHttp = this.requestOtpHttp.bind(this)
		this.verifyOtp = this.verifyOtp.bind(this)
		this.verifyOtpHttp = this.verifyOtpHttp.bind(this)
		this.cuestionario = this.cuestionario.bind(this)
		this.cuestionarioHttp = this.cuestionarioHttp.bind(this)
		this.evaluarElegibilidad = this.evaluarElegibilidad.bind(this)
		this.evaluarElegibilidadHttp = this.evaluarElegibilidadHttp.bind(this)
		this.elegibilidadActual = this.elegibilidadActual.bind(this)
		this.elegibilidadActualHttp = this.elegibilidadActualHttp.bind(this)
		this.estatusPorCodigo = this.estatusPorCodigo.bind(this)
		this.estatusPorCodigoHttp = this.estatusPorCodigoHttp.bind(this)
		this.activar = this.activar.bind(this)
		this.activarHttp = this.activarHttp.bind(this)
	}

	// -------------------------------------------------------------------------
	// Alta
	// -------------------------------------------------------------------------

	async create({ body, req }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await donadoresService.create(body as any, clientIp(req))

			await registrarAuditoria({
				accion: "crear",
				entidad: "rv_donador",
				entidadId: resultado.id,
				// Solo el código, nunca los datos personales que acaban de entrar.
				datosDespues: { codigo_registro: resultado.codigo_registro, estatus: resultado.estatus },
				ip: clientIp(req),
				userAgent: userAgent(req),
				ruta: req?.originalUrl ?? null,
				metodoHttp: req?.method ?? null,
			})

			return created(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			switch (mensaje) {
				case "Email already registered":
					return conflict("Este correo electrónico ya está registrado")
				case "CURP already registered":
					return conflict("Esta CURP ya está registrada")
				case "Age out of range":
					return badRequest(
						"La donación de células madre requiere tener entre 18 y 35 años cumplidos",
					)
				case "Invalid CURP":
					return badRequest("La CURP no es válida. Verifique que esté correctamente capturada")
				case "CURP birth date mismatch":
					return badRequest("La CURP no corresponde con la fecha de nacimiento capturada")
				case "CURP sex mismatch":
					return badRequest("La CURP no corresponde con el sexo seleccionado")
				case "CURP name mismatch":
					return badRequest("La CURP no corresponde con el nombre y apellidos capturados")
				case "Invalid birth date":
					return badRequest("La fecha de nacimiento no es válida")
				case "Invalid sexo":
					return badRequest("El sexo seleccionado no es válido")
				default:
					throw error
			}
		}
	}

	// -------------------------------------------------------------------------
	// OTP
	// -------------------------------------------------------------------------

	async requestOtp({ body, req }: ControllerInput): Promise<ControllerResult> {
		const email = String(body?.email || "")

		try {
			const resultado = await donadoresService.requestOtpByEmail(email, clientIp(req))
			return ok(resultado, { mensaje: "Se envió un código de verificación al correo indicado" })
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			// "No existe", "ya verificado" y "dado de baja" responden igual: este
			// endpoint es público y no debe servir para averiguar qué correos
			// están registrados en el sistema.
			if (
				mensaje === "Donador not found" ||
				mensaje === "Email already verified" ||
				mensaje === "Donador not active"
			) {
				return ok(
					{ otp_enviado: true },
					{ mensaje: "Si el correo corresponde a un registro pendiente, recibirá un código" },
				)
			}
			throw error
		}
	}

	async verifyOtp({ body, req }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await donadoresService.verifyOtpByEmail(
				String(body?.email || ""),
				String(body?.otp || ""),
			)

			await registrarAuditoria({
				accion: "verificar_correo",
				entidad: "rv_donador",
				entidadId: resultado.id,
				datosDespues: { estatus: resultado.estatus },
				ip: clientIp(req),
				userAgent: userAgent(req),
				ruta: req?.originalUrl ?? null,
				metodoHttp: req?.method ?? null,
			})

			return ok({
				codigo_registro: resultado.codigo_registro,
				estatus: resultado.estatus,
				email_verificado: resultado.email_verificado,
				// Quien prueba que controla el correo recibe la sesión con la que
				// el resto del wizard actúa sobre SU registro y solo sobre él.
				token: emitirSesionDonador(resultado.id),
			})
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			switch (mensaje) {
				case "OTP attempts exceeded":
					return {
						status: 429,
						message: `Superó los ${OTP_MAX_INTENTOS} intentos permitidos. Solicite un código nuevo`,
						data: null,
					}
				case "OTP invalid":
					return badRequest("El código de verificación no es correcto")
				case "OTP expired or not found":
					return badRequest("El código venció o no existe. Solicite uno nuevo")
				case "Email already verified":
					return conflict("Este correo ya fue verificado")
				case "Donador not found":
					return notFound("No existe un registro con ese correo electrónico")
				default:
					throw error
			}
		}
	}

	// -------------------------------------------------------------------------
	// Elegibilidad
	// -------------------------------------------------------------------------

	/** El frontend renderiza el cuestionario desde aquí: una sola fuente. */
	async cuestionario(): Promise<ControllerResult> {
		return ok(await obtenerCuestionario())
	}

	async evaluarElegibilidad({ body, req }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await donadoresService.evaluateEligibility({
				donadorId: Number(body?.donador_id),
				respuestas: body?.respuestas ?? {},
				fechasEvento: body?.fechas_evento ?? {},
			})

			await registrarAuditoria({
				accion: "evaluar_elegibilidad",
				entidad: "rv_elegibilidad",
				entidadId: resultado.donador_id,
				datosDespues: {
					resultado: resultado.resultado,
					bloqueado_hasta: resultado.bloqueado_hasta,
					version_cuestionario: resultado.version_cuestionario,
				},
				ip: clientIp(req),
				userAgent: userAgent(req),
				ruta: req?.originalUrl ?? null,
				metodoHttp: req?.method ?? null,
			})

			return created(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""

			if (mensaje.startsWith("Eligibility incomplete")) {
				const faltantes = mensaje.split(": ")[1]?.split(",") ?? []
				return badRequest("Debe responder todas las preguntas del cuestionario", { faltantes })
			}
			if (mensaje.startsWith("Event date required")) {
				const clave = mensaje.split(": ")[1] ?? ""
				return badRequest(
					"Indique la fecha en que ocurrió el evento para poder calcular el periodo de espera",
					{ campo: `fechas_evento.${clave}` },
				)
			}
			if (mensaje.startsWith("Event date in future")) {
				const clave = mensaje.split(": ")[1] ?? ""
				return badRequest("La fecha del evento no puede ser futura", {
					campo: `fechas_evento.${clave}`,
				})
			}

			switch (mensaje) {
				case "Donador not found":
					return notFound("No existe el donador indicado")
				case "Email not verified":
					return forbidden("Debe verificar su correo electrónico antes de continuar")
				case "Donador not active":
					return forbidden("Este registro no está activo")
				default:
					throw error
			}
		}
	}

	async elegibilidadActual({ query }: ControllerInput): Promise<ControllerResult> {
		const donadorId = Number(query?.donador_id)
		if (!Number.isInteger(donadorId) || donadorId <= 0) {
			return badRequest("El identificador de donador no es válido")
		}

		try {
			const resultado = await donadoresService.getCurrentEligibility(donadorId)
			if (!resultado) return notFound("Este donador aún no ha contestado el cuestionario")
			return ok(resultado)
		} catch (error) {
			if (error instanceof Error && error.message === "Donador not found") {
				return notFound("No existe el donador indicado")
			}
			throw error
		}
	}

	// -------------------------------------------------------------------------
	// Consulta pública y administración
	// -------------------------------------------------------------------------

	async estatusPorCodigo({ params }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await donadoresService.getStatusByCodigo(String(params?.codigo || ""))
			return ok(resultado)
		} catch (error) {
			if (error instanceof Error && error.message === "Donador not found") {
				return notFound("No existe un registro con ese código")
			}
			throw error
		}
	}

	async activar({ params, body, auth, req }: ControllerInput): Promise<ControllerResult> {
		const id = Number(params?.id)
		if (!Number.isInteger(id) || id <= 0) {
			return badRequest("El identificador de donador no es válido")
		}

		const activo = body?.activo !== false

		try {
			const resultado = await donadoresService.activateById(id, activo)

			await registrarAuditoria({
				usuario: auth,
				accion: activo ? "activar" : "desactivar",
				entidad: "rv_donador",
				entidadId: id,
				datosDespues: { activo },
				ip: clientIp(req),
				userAgent: userAgent(req),
				ruta: req?.originalUrl ?? null,
				metodoHttp: req?.method ?? null,
			})

			return ok(resultado)
		} catch (error) {
			if (error instanceof Error && error.message === "Donador not found") {
				return notFound("No existe el donador indicado")
			}
			throw error
		}
	}

	// --- Wrappers HTTP --------------------------------------------------------

	async createHttp(req: any): Promise<ControllerResult> {
		return this.create({ body: req.body, req })
	}

	async requestOtpHttp(req: any): Promise<ControllerResult> {
		return this.requestOtp({ body: req.body, req })
	}

	async verifyOtpHttp(req: any): Promise<ControllerResult> {
		return this.verifyOtp({ body: req.body, req })
	}

	async cuestionarioHttp(): Promise<ControllerResult> {
		return this.cuestionario()
	}

	async evaluarElegibilidadHttp(req: any): Promise<ControllerResult> {
		return this.evaluarElegibilidad({ body: req.body, req })
	}

	async elegibilidadActualHttp(req: any): Promise<ControllerResult> {
		return this.elegibilidadActual({ query: req.query, req })
	}

	async estatusPorCodigoHttp(req: any): Promise<ControllerResult> {
		return this.estatusPorCodigo({ params: req.params, req })
	}

	async activarHttp(req: any): Promise<ControllerResult> {
		return this.activar({ params: req.params, body: req.body, auth: req.auth, req })
	}
}

export default new DonadoresController()
