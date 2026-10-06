import {
	badRequest,
	clientIp,
	created,
	forbidden,
	notFound,
	ok,
	parsePagination,
	userAgent,
} from "@/core"
import { AuthPayload, ControllerInput, ControllerResult } from "@/types/controller"

import compatibilidadService from "./services/compatibilidad.service"
import { CriterioBusqueda } from "./services/matching.service"

const CRITERIOS: CriterioBusqueda[] = ["8/8", "10/10", "12/12"]

/**
 * Usuario de la operación.
 *
 * `verifyToken` garantiza que `req.auth` exista antes de llegar aquí; el
 * `throw` es una red de seguridad ante un montaje mal hecho, no un caso
 * esperado. Una búsqueda o una revelación sin usuario identificado no debe
 * ejecutarse: el registro de auditoría quedaría inservible.
 */
const resolverUsuario = (auth?: AuthPayload | null): AuthPayload => {
	if (!auth) throw new Error("Missing authenticated user")
	return auth
}

class CompatibilidadController {
	constructor() {
		this.buscar = this.buscar.bind(this)
		this.buscarHttp = this.buscarHttp.bind(this)
		this.historial = this.historial.bind(this)
		this.historialHttp = this.historialHttp.bind(this)
		this.detalle = this.detalle.bind(this)
		this.detalleHttp = this.detalleHttp.bind(this)
		this.revelar = this.revelar.bind(this)
		this.revelarHttp = this.revelarHttp.bind(this)
	}

	async buscar({ body, auth, req }: ControllerInput): Promise<ControllerResult> {
		const criterio = String(body?.criterio || "10/10") as CriterioBusqueda
		if (!CRITERIOS.includes(criterio)) {
			return badRequest(`El criterio debe ser uno de: ${CRITERIOS.join(", ")}`)
		}

		const hlaPaciente = body?.hla_paciente
		if (!hlaPaciente || typeof hlaPaciente !== "object" || Array.isArray(hlaPaciente)) {
			return badRequest("Debe enviar el perfil HLA del paciente en 'hla_paciente'")
		}

		const puntajeMinimo =
			body?.puntaje_minimo !== undefined ? Number(body.puntaje_minimo) : undefined
		if (puntajeMinimo !== undefined && (!Number.isInteger(puntajeMinimo) || puntajeMinimo < 0)) {
			return badRequest("El puntaje mínimo no es válido")
		}

		try {
			const resultado = await compatibilidadService.buscar({
				usuario: resolverUsuario(auth),
				hlaPaciente,
				criterio,
				puntajeMinimo,
				referenciaCaso: body?.referencia_caso ?? null,
				ip: clientIp(req),
			})
			return ok(resultado)
		} catch (error) {
			if (error instanceof Error && error.message === "Patient HLA empty") {
				return badRequest(
					"El perfil HLA del paciente no contiene ningún alelo válido para el criterio seleccionado",
				)
			}
			throw error
		}
	}

	async historial({ query, auth }: ControllerInput): Promise<ControllerResult> {
		const { page, limit } = parsePagination(query)

		// `mias=true` acota al usuario en sesión; sin eso se ve todo el historial,
		// que es lo que necesita el oficial de privacidad en una auditoría.
		const usuarioId = query?.mias === "true" ? resolverUsuario(auth).id : null

		const { busquedas, total } = await compatibilidadService.historial({
			usuarioId,
			page,
			limit,
		})
		return ok(busquedas, { page, limit, total, paginas: Math.ceil(total / limit) })
	}

	async detalle({ params }: ControllerInput): Promise<ControllerResult> {
		try {
			return ok(await compatibilidadService.detalle(String(params?.busquedaId || "")))
		} catch (error) {
			if (error instanceof Error && error.message === "Busqueda not found") {
				return notFound("No existe la búsqueda indicada")
			}
			throw error
		}
	}

	async revelar({ params, body, auth, req }: ControllerInput): Promise<ControllerResult> {
		const codigo = String(params?.codigo || "").trim()
		const justificacion = String(body?.justificacion || "")

		try {
			const resultado = await compatibilidadService.revelar({
				usuario: resolverUsuario(auth),
				codigoRegistro: codigo,
				justificacion,
				busquedaId: body?.busqueda_id ?? null,
				referenciaCaso: body?.referencia_caso ?? null,
				ip: clientIp(req),
				userAgent: userAgent(req),
			})
			return created(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			switch (mensaje) {
				case "Justification too short":
					return badRequest(
						"La justificación debe tener al menos 20 caracteres. Explique por qué necesita conocer la identidad de este donador; esta acción queda registrada de forma permanente",
					)
				case "Donador not found":
					return notFound("No existe un donador con ese código de registro")
				case "Donador blocked":
					return forbidden(
						"Este donador revocó su consentimiento o sus datos están bloqueados. No es posible revelar su identidad",
					)
				default:
					throw error
			}
		}
	}

	async buscarHttp(req: any) {
		return this.buscar({ body: req.body, auth: req.auth, req })
	}
	async historialHttp(req: any) {
		return this.historial({ query: req.query, auth: req.auth, req })
	}
	async detalleHttp(req: any) {
		return this.detalle({ params: req.params, req })
	}
	async revelarHttp(req: any) {
		return this.revelar({ params: req.params, body: req.body, auth: req.auth, req })
	}
}

export default new CompatibilidadController()
