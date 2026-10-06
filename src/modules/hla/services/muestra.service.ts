import db from "@/config/db/redvida"

/**
 * Trazabilidad de la muestra biológica — cadena de custodia (NOM-253).
 *
 * Cierra el recorrido **donador → muestra → laboratorio → perfil HLA**. Sin
 * esto no hay forma de auditar de dónde salió un perfil inmunogenético, que es
 * justo lo que exige la norma.
 *
 * El estatus avanza en un orden fijo. Permitir saltos —marcar "recibida" algo
 * que nunca se envió— rompería la cadena de custodia que la tabla existe para
 * documentar.
 */

export type EstatusMuestra = "tomada" | "enviada" | "recibida" | "procesada" | "rechazada"

/** Transiciones admitidas. `rechazada` es terminal y accesible desde cualquier punto. */
const TRANSICIONES: Record<EstatusMuestra, EstatusMuestra[]> = {
	tomada: ["enviada", "rechazada"],
	enviada: ["recibida", "rechazada"],
	recibida: ["procesada", "rechazada"],
	procesada: [],
	rechazada: [],
}

class MuestraService {
	constructor() {
		this.registrarToma = this.registrarToma.bind(this)
		this.cambiarEstatus = this.cambiarEstatus.bind(this)
		this.porDonador = this.porDonador.bind(this)
		this.cadenaDeCustodia = this.cadenaDeCustodia.bind(this)
	}

	/** Registra la toma de muestra. Es el inicio de la cadena de custodia. */
	async registrarToma(entrada: {
		codigoRegistro: string
		folioMuestra: string
		tipoMuestra: "hisopo_bucal" | "sangre_periferica"
		cluesToma?: string | null
		fechaToma?: Date
		responsableToma?: string | null
		laboratorioDestino?: string | null
		usuarioId?: number | null
	}) {
		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: entrada.codigoRegistro },
			attributes: ["id", "estatus", "activo", "ciclo_dato"],
			raw: true,
		})
		if (!donador) throw new Error("Donador not found")
		if (!donador.activo || donador.ciclo_dato !== "activo") throw new Error("Donador not active")

		// Tomar muestra a quien no firmó el consentimiento sería obtener material
		// biológico sin base legal.
		if (!["elegible", "tipificado", "disponible"].includes(donador.estatus)) {
			throw new Error("Donador not eligible")
		}

		const duplicado = await db.RV_MUESTRA.findOne({
			where: { folio_muestra: entrada.folioMuestra },
			attributes: ["id"],
			raw: true,
		})
		if (duplicado) throw new Error("Folio already registered")

		if (entrada.cluesToma) {
			const clues = await db.RV_CAT_CLUES.findOne({
				where: { clues: entrada.cluesToma },
				attributes: ["clues", "es_centro_toma"],
				raw: true,
			})
			if (!clues) throw new Error("CLUES not found")
			if (!clues.es_centro_toma) throw new Error("CLUES not a collection center")
		}

		const muestra = await db.RV_MUESTRA.create({
			donador_id: donador.id,
			folio_muestra: entrada.folioMuestra,
			tipo_muestra: entrada.tipoMuestra,
			clues_toma: entrada.cluesToma ?? null,
			fecha_toma: entrada.fechaToma ?? new Date(),
			responsable_toma: entrada.responsableToma ?? null,
			laboratorio_destino: entrada.laboratorioDestino ?? null,
			estatus: "tomada",
			registrado_por: entrada.usuarioId ?? null,
		})

		return {
			id: muestra.id,
			folio_muestra: muestra.folio_muestra,
			codigo_registro: entrada.codigoRegistro,
			estatus: muestra.estatus,
			fecha_toma: muestra.fecha_toma,
		}
	}

	/** Avanza la muestra en la cadena de custodia. */
	async cambiarEstatus(entrada: {
		folio: string
		nuevoEstatus: EstatusMuestra
		motivoRechazo?: string | null
		fecha?: Date
	}) {
		const muestra = await db.RV_MUESTRA.findOne({ where: { folio_muestra: entrada.folio } })
		if (!muestra) throw new Error("Muestra not found")

		const permitidas = TRANSICIONES[muestra.estatus as EstatusMuestra] ?? []
		if (!permitidas.includes(entrada.nuevoEstatus)) {
			throw new Error(
				`Invalid transition:${muestra.estatus}->${entrada.nuevoEstatus}:${permitidas.join(",") || "ninguna"}`,
			)
		}

		// `ck_rv_muestra_rechazo` lo exige, pero fallar aquí da mejor mensaje.
		if (entrada.nuevoEstatus === "rechazada" && !entrada.motivoRechazo?.trim()) {
			throw new Error("Rejection reason required")
		}

		const ahora = entrada.fecha ?? new Date()
		const cambios: Record<string, unknown> = { estatus: entrada.nuevoEstatus }

		if (entrada.nuevoEstatus === "enviada") cambios.fecha_envio = ahora
		if (entrada.nuevoEstatus === "recibida") cambios.fecha_recepcion = ahora
		if (entrada.nuevoEstatus === "rechazada") cambios.motivo_rechazo = entrada.motivoRechazo

		await db.RV_MUESTRA.update(cambios, { where: { id: muestra.id } })

		return {
			folio_muestra: muestra.folio_muestra,
			estatus_anterior: muestra.estatus,
			estatus: entrada.nuevoEstatus,
			fecha: ahora,
		}
	}

	/** Muestras de un donador, de la más reciente a la más antigua. */
	async porDonador(codigoRegistro: string) {
		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: codigoRegistro },
			attributes: ["id"],
			raw: true,
		})
		if (!donador) throw new Error("Donador not found")

		const muestras = await db.RV_MUESTRA.findAll({
			where: { donador_id: donador.id },
			attributes: [
				"id",
				"folio_muestra",
				"tipo_muestra",
				"clues_toma",
				"fecha_toma",
				"responsable_toma",
				"laboratorio_destino",
				"fecha_envio",
				"fecha_recepcion",
				"estatus",
				"motivo_rechazo",
				"lote_id",
			],
			order: [["fecha_toma", "DESC"]],
			raw: true,
		})

		return { codigo_registro: codigoRegistro, total: muestras.length, muestras }
	}

	/**
	 * Reconstruye la cadena hacia atrás desde un perfil HLA.
	 *
	 * Es la consulta que exige el criterio de aceptación de RV-5.4: dado un
	 * perfil, poder responder qué muestra lo originó, quién la tomó, dónde y
	 * cuándo.
	 */
	async cadenaDeCustodia(codigoRegistro: string) {
		const perfiles = await db.RV_DONADOR_HLA.findAll({
			where: { codigo_registro: codigoRegistro },
			attributes: ["locus", "alelo_1_raw", "alelo_2_raw", "lote_id", "muestra_id", "fecha_tipificacion"],
			raw: true,
		})

		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: codigoRegistro },
			attributes: ["id"],
			raw: true,
		})
		if (!donador) throw new Error("Donador not found")

		const muestras = await db.RV_MUESTRA.findAll({
			where: { donador_id: donador.id },
			attributes: [
				"id",
				"folio_muestra",
				"tipo_muestra",
				"clues_toma",
				"fecha_toma",
				"responsable_toma",
				"laboratorio_destino",
				"estatus",
				"lote_id",
			],
			raw: true,
		})

		const lotesIds = [
			...new Set(perfiles.map((p) => p.lote_id).filter((id): id is number => id != null)),
		]
		const lotes = lotesIds.length
			? await db.RV_LOTE_TIPIFICACION.findAll({
					where: { id: lotesIds },
					attributes: ["id", "nombre_archivo", "formato", "laboratorio", "procesado_en"],
					raw: true,
				})
			: []

		return {
			codigo_registro: codigoRegistro,
			perfiles,
			muestras,
			lotes,
			/** FALSE cuando hay perfil pero no se puede rastrear su muestra de origen. */
			trazabilidad_completa:
				perfiles.length > 0 && muestras.length > 0 && perfiles.every((p) => p.lote_id != null),
		}
	}
}

export default new MuestraService()
