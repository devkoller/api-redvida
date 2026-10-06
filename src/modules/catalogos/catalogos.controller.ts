import { badRequest, notFound, ok } from "@/core"
import { ControllerInput, ControllerResult } from "@/types/controller"

import catalogosService, { TIPOS_DISPONIBLES } from "./services/catalogos.service"

/**
 * Controller de catálogos.
 *
 * No conoce Express ni Sequelize: recibe `ControllerInput`, devuelve
 * `ControllerResult` y traduce los mensajes técnicos del servicio a códigos
 * HTTP con texto en español.
 */
class CatalogosController {
	constructor() {
		this.listar = this.listar.bind(this)
		this.listarHttp = this.listarHttp.bind(this)
		this.municipios = this.municipios.bind(this)
		this.municipiosHttp = this.municipiosHttp.bind(this)
		this.estados = this.estados.bind(this)
		this.estadosHttp = this.estadosHttp.bind(this)
	}

	async listar({ params }: ControllerInput): Promise<ControllerResult> {
		const tipo = String(params?.tipo || "").trim()

		try {
			const datos = await catalogosService.listar(tipo)
			return ok(datos, { tipo, total: datos.length })
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			if (mensaje === "Catalog not found") {
				return notFound(
					`El catálogo "${tipo}" no existe. Disponibles: ${TIPOS_DISPONIBLES.join(", ")}`,
				)
			}
			throw error
		}
	}

	async estados({ params }: ControllerInput): Promise<ControllerResult> {
		const paisId = Number(params?.paisId)
		if (!Number.isInteger(paisId) || paisId <= 0) {
			return badRequest("El identificador de país no es válido")
		}

		const datos = await catalogosService.estadosPorPais(paisId)
		return ok(datos, { pais_id: paisId, total: datos.length })
	}

	async municipios({ params }: ControllerInput): Promise<ControllerResult> {
		const estadoId = Number(params?.estadoId)
		if (!Number.isInteger(estadoId) || estadoId <= 0) {
			return badRequest("El identificador de estado no es válido")
		}

		const datos = await catalogosService.municipiosPorEstado(estadoId)
		return ok(datos, { estado_id: estadoId, total: datos.length })
	}

	// --- Wrappers HTTP: el único punto que conoce la forma de `Request` -------

	async listarHttp(req: any): Promise<ControllerResult> {
		return this.listar({ params: req.params })
	}

	async estadosHttp(req: any): Promise<ControllerResult> {
		return this.estados({ params: req.params })
	}

	async municipiosHttp(req: any): Promise<ControllerResult> {
		return this.municipios({ params: req.params })
	}
}

export default new CatalogosController()
