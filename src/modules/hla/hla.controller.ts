import db from "@/config/db/redvida"
import { badRequest, conflict, created, notFound, ok, parsePagination } from "@/core"
import { ControllerInput, ControllerResult } from "@/types/controller"

import hlaIngestaService from "./services/hla-ingesta.service"
import muestraService from "./services/muestra.service"

/**
 * Controller de HLA y muestras.
 *
 * Traduce los mensajes técnicos del servicio a HTTP con texto en español.
 * Varios mensajes llevan contexto tras `:` —`"Invalid transition:tomada->recibida:enviada"`—
 * para poder decirle a quien opera qué transición sí era válida.
 */
class HlaController {
	constructor() {
		this.subirLote = this.subirLote.bind(this)
		this.subirLoteHttp = this.subirLoteHttp.bind(this)
		this.listarLotes = this.listarLotes.bind(this)
		this.listarLotesHttp = this.listarLotesHttp.bind(this)
		this.detalleLote = this.detalleLote.bind(this)
		this.detalleLoteHttp = this.detalleLoteHttp.bind(this)
		this.erroresLote = this.erroresLote.bind(this)
		this.erroresLoteHttp = this.erroresLoteHttp.bind(this)
		this.perfilDonador = this.perfilDonador.bind(this)
		this.perfilDonadorHttp = this.perfilDonadorHttp.bind(this)
		this.capturaManual = this.capturaManual.bind(this)
		this.capturaManualHttp = this.capturaManualHttp.bind(this)
		this.registrarMuestra = this.registrarMuestra.bind(this)
		this.registrarMuestraHttp = this.registrarMuestraHttp.bind(this)
		this.cambiarEstatusMuestra = this.cambiarEstatusMuestra.bind(this)
		this.cambiarEstatusMuestraHttp = this.cambiarEstatusMuestraHttp.bind(this)
		this.muestrasDonador = this.muestrasDonador.bind(this)
		this.muestrasDonadorHttp = this.muestrasDonadorHttp.bind(this)
		this.cadenaCustodia = this.cadenaCustodia.bind(this)
		this.cadenaCustodiaHttp = this.cadenaCustodiaHttp.bind(this)
	}

	// --- Lotes ---------------------------------------------------------------

	async subirLote({ files, auth }: ControllerInput): Promise<ControllerResult> {
		const archivo = (files as any)?.archivo ?? (files as any)?.file
		if (!archivo) {
			return badRequest("Debe adjuntar un archivo en el campo 'archivo'")
		}
		// `express-fileupload` devuelve un arreglo si se suben varios con el
		// mismo nombre; aquí solo se procesa uno por lote.
		const subido = Array.isArray(archivo) ? archivo[0] : archivo

		try {
			const resultado = await hlaIngestaService.procesar({
				buffer: subido.data,
				nombreArchivo: subido.name,
				usuarioId: auth?.id ?? null,
			})

			// Un lote que falla la validación no es un error de la petición: se
			// recibió y se procesó correctamente, y el resultado es el reporte.
			return resultado.estatus === "completado" ? created(resultado) : ok(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""

			if (mensaje.startsWith("Batch already processed")) {
				const loteId = mensaje.split(":")[1]
				return conflict(
					"Este archivo ya fue procesado anteriormente. Si desea recargarlo, modifíquelo o use la captura manual",
					{ lote_id: Number(loteId) },
				)
			}
			if (mensaje.startsWith("File unreadable")) {
				return badRequest(`No fue posible leer el archivo: ${mensaje.split(":").slice(1).join(":")}`)
			}
			if (mensaje.includes("Extensión no admitida")) {
				return badRequest(mensaje)
			}
			throw error
		}
	}

	async listarLotes({ query }: ControllerInput): Promise<ControllerResult> {
		const { page, limit, offset } = parsePagination(query)
		const where: Record<string, unknown> = {}
		if (query?.estatus) where.estatus = String(query.estatus)

		const { rows, count } = await db.RV_LOTE_TIPIFICACION.findAndCountAll({
			where,
			attributes: [
				"id",
				"nombre_archivo",
				"formato",
				"laboratorio",
				"total_registros",
				"procesados",
				"errores",
				"estatus",
				"procesado_en",
				"createdAt",
			],
			order: [["createdAt", "DESC"]],
			limit,
			offset,
			raw: true,
		})

		return ok(rows, { page, limit, total: count, paginas: Math.ceil(count / limit) })
	}

	async detalleLote({ params }: ControllerInput): Promise<ControllerResult> {
		const id = Number(params?.id)
		if (!Number.isInteger(id) || id <= 0) return badRequest("El identificador de lote no es válido")

		const lote = await db.RV_LOTE_TIPIFICACION.findByPk(id, { raw: true })
		if (!lote) return notFound("No existe el lote indicado")

		const perfiles = await db.RV_DONADOR_HLA.count({ where: { lote_id: id } })
		return ok({ ...lote, perfiles_cargados: perfiles })
	}

	async erroresLote({ params }: ControllerInput): Promise<ControllerResult> {
		const id = Number(params?.id)
		if (!Number.isInteger(id) || id <= 0) return badRequest("El identificador de lote no es válido")

		const lote = await db.RV_LOTE_TIPIFICACION.findByPk(id, {
			attributes: ["id", "nombre_archivo", "estatus", "errores", "log"],
			raw: true,
		})
		if (!lote) return notFound("No existe el lote indicado")

		return ok({
			lote_id: lote.id,
			nombre_archivo: lote.nombre_archivo,
			estatus: lote.estatus,
			total_errores: lote.errores,
			errores: lote.log ?? [],
		})
	}

	// --- Perfil HLA ----------------------------------------------------------

	async perfilDonador({ params }: ControllerInput): Promise<ControllerResult> {
		const codigo = String(params?.codigo || "").trim()
		if (!codigo) return badRequest("Debe indicar el código de registro")

		return ok(await hlaIngestaService.perfilPorCodigo(codigo))
	}

	async capturaManual({ params, body, auth }: ControllerInput): Promise<ControllerResult> {
		const codigo = String(params?.codigo || "").trim()

		try {
			const resultado = await hlaIngestaService.capturaManual({
				codigo,
				locus: String(body?.locus || ""),
				alelo_1: String(body?.alelo_1 || ""),
				alelo_2: String(body?.alelo_2 || ""),
				gl_string: body?.gl_string,
				metodo: body?.metodo,
				laboratorio: body?.laboratorio,
				fecha: body?.fecha,
				usuarioId: auth?.id ?? null,
			})
			return created(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			if (mensaje.startsWith("Validation failed")) {
				return badRequest(mensaje.split(":").slice(1).join(":").trim())
			}
			throw error
		}
	}

	// --- Muestras ------------------------------------------------------------

	async registrarMuestra({ body, auth }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await muestraService.registrarToma({
				codigoRegistro: String(body?.codigo_registro || ""),
				folioMuestra: String(body?.folio_muestra || ""),
				tipoMuestra: body?.tipo_muestra,
				cluesToma: body?.clues_toma ?? null,
				fechaToma: body?.fecha_toma ? new Date(body.fecha_toma) : undefined,
				responsableToma: body?.responsable_toma ?? null,
				laboratorioDestino: body?.laboratorio_destino ?? null,
				usuarioId: auth?.id ?? null,
			})
			return created(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""
			switch (mensaje) {
				case "Donador not found":
					return notFound("No existe un donador con ese código de registro")
				case "Donador not active":
					return badRequest("Este donador no está activo")
				case "Donador not eligible":
					return badRequest(
						"El donador debe haber firmado el consentimiento antes de registrar una muestra",
					)
				case "Folio already registered":
					return conflict("Ya existe una muestra con ese folio")
				case "CLUES not found":
					return badRequest("La CLUES indicada no existe en el catálogo")
				case "CLUES not a collection center":
					return badRequest("El establecimiento indicado no está habilitado como centro de toma")
				default:
					throw error
			}
		}
	}

	async cambiarEstatusMuestra({ params, body }: ControllerInput): Promise<ControllerResult> {
		try {
			const resultado = await muestraService.cambiarEstatus({
				folio: String(params?.folio || ""),
				nuevoEstatus: body?.estatus,
				motivoRechazo: body?.motivo_rechazo ?? null,
			})
			return ok(resultado)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : ""

			if (mensaje.startsWith("Invalid transition")) {
				const [, transicion, permitidas] = mensaje.split(":")
				const [desde, hacia] = (transicion ?? "").split("->")
				return conflict(
					`No se puede pasar de "${desde}" a "${hacia}". Desde "${desde}" solo se admite: ${permitidas}`,
				)
			}
			if (mensaje === "Rejection reason required") {
				return badRequest("Debe indicar el motivo del rechazo")
			}
			if (mensaje === "Muestra not found") {
				return notFound("No existe una muestra con ese folio")
			}
			throw error
		}
	}

	async muestrasDonador({ params }: ControllerInput): Promise<ControllerResult> {
		try {
			return ok(await muestraService.porDonador(String(params?.codigo || "")))
		} catch (error) {
			if (error instanceof Error && error.message === "Donador not found") {
				return notFound("No existe un donador con ese código de registro")
			}
			throw error
		}
	}

	async cadenaCustodia({ params }: ControllerInput): Promise<ControllerResult> {
		try {
			return ok(await muestraService.cadenaDeCustodia(String(params?.codigo || "")))
		} catch (error) {
			if (error instanceof Error && error.message === "Donador not found") {
				return notFound("No existe un donador con ese código de registro")
			}
			throw error
		}
	}

	// --- Wrappers HTTP -------------------------------------------------------

	async subirLoteHttp(req: any) {
		return this.subirLote({ files: req.files, auth: req.auth, req })
	}
	async listarLotesHttp(req: any) {
		return this.listarLotes({ query: req.query, req })
	}
	async detalleLoteHttp(req: any) {
		return this.detalleLote({ params: req.params, req })
	}
	async erroresLoteHttp(req: any) {
		return this.erroresLote({ params: req.params, req })
	}
	async perfilDonadorHttp(req: any) {
		return this.perfilDonador({ params: req.params, req })
	}
	async capturaManualHttp(req: any) {
		return this.capturaManual({ params: req.params, body: req.body, auth: req.auth, req })
	}
	async registrarMuestraHttp(req: any) {
		return this.registrarMuestra({ body: req.body, auth: req.auth, req })
	}
	async cambiarEstatusMuestraHttp(req: any) {
		return this.cambiarEstatusMuestra({ params: req.params, body: req.body, req })
	}
	async muestrasDonadorHttp(req: any) {
		return this.muestrasDonador({ params: req.params, req })
	}
	async cadenaCustodiaHttp(req: any) {
		return this.cadenaCustodia({ params: req.params, req })
	}
}

export default new HlaController()
