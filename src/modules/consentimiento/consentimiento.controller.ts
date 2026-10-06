import {
	badRequest,
	clientIp,
	conflict,
	created,
	forbidden,
	notFound,
	ok,
	registrarAuditoria,
	userAgent,
} from "@/core"
import { ControllerInput, ControllerResult } from "@/types/controller"

import consentimientoService from "./services/consentimiento.service"

class ConsentimientoController {
	constructor() {
		this.vigente = this.vigente.bind(this)
		this.vigenteHttp = this.vigenteHttp.bind(this)
		this.aceptar = this.aceptar.bind(this)
		this.aceptarHttp = this.aceptarHttp.bind(this)
		this.historial = this.historial.bind(this)
		this.historialHttp = this.historialHttp.bind(this)
	}

	async vigente(): Promise<ControllerResult> {
		return ok(await consentimientoService.obtenerVigente())
	}

	async aceptar({ body, req }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await consentimientoService.aceptar({
				donadorId: Number(body?.donador_id),
				version: String(body?.version),
				hashDocumento: String(body?.hash_documento),
				firmaBase64: body?.firma_base64 ?? null,
				acepta: body?.acepta === true,
				aceptaAviso: body?.acepta_aviso === true,
				ip: clientIp(req),
				userAgent: userAgent(req),
			})

			await registrarAuditoria({
				accion: "otorgar_consentimiento",
				entidad: "rv_consentimiento",
				entidadId: resultado.id,
				datosDespues: {
					codigo_registro: resultado.codigo_registro,
					version_documento: resultado.version_documento,
					hash_documento: resultado.hash_documento,
				},
				ip: clientIp(req),
				userAgent: userAgent(req),
				ruta: req?.originalUrl ?? null,
				metodoHttp: req?.method ?? null,
			})

			return created(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			switch (mensaje) {
				case "Document hash mismatch":
					// 409 y no 400: los datos son correctos, lo que cambió es el
					// documento mientras la persona lo leía. Debe recargarlo.
					return conflict(
						"El documento de consentimiento cambió mientras lo revisaba. Vuelva a cargarlo y léalo de nuevo antes de aceptar",
					)
				case "Consent already granted":
					return conflict("Ya existe un consentimiento firmado para esta versión del documento")
				case "Consent version not found":
					return notFound("La versión del documento no existe")
				case "Consent not granted":
					return badRequest("Debe aceptar el consentimiento informado para continuar")
				case "Privacy notice not accepted":
					return badRequest("Debe aceptar el aviso de privacidad para continuar")
				case "Donador not found":
					return notFound("No existe el donador indicado")
				case "Email not verified":
					return forbidden("Debe verificar su correo electrónico antes de continuar")
				case "Donador not active":
					return forbidden("Este registro no está activo")
				case "Eligibility required":
					return forbidden("Debe responder el cuestionario de salud antes de firmar")
				case "Donador not eligible":
					return forbidden(
						"Según el cuestionario de salud, en este momento no es posible incorporarlo al registro",
					)
				case "Invalid signature format":
					return badRequest("La firma no es una imagen PNG válida")
				case "Signature too large":
					return badRequest("La imagen de la firma excede el tamaño permitido")
				default:
					throw error
			}
		}
	}

	async historial({ params }: ControllerInput): Promise<ControllerResult> {
		const donadorId = Number(params?.donadorId)
		if (!Number.isInteger(donadorId) || donadorId <= 0) {
			return badRequest("El identificador de donador no es válido")
		}

		try {
			return ok(await consentimientoService.historialPorDonador(donadorId))
		} catch (error) {
			if (error instanceof Error && error.message === "Donador not found") {
				return notFound("No existe el donador indicado")
			}
			throw error
		}
	}

	async vigenteHttp(): Promise<ControllerResult> {
		return this.vigente()
	}

	async aceptarHttp(req: any): Promise<ControllerResult> {
		return this.aceptar({ body: req.body, req })
	}

	async historialHttp(req: any): Promise<ControllerResult> {
		return this.historial({ params: req.params, req })
	}
}

export default new ConsentimientoController()
