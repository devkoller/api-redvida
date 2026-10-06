import { createHash } from "crypto"
import { Op, Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"
import {
	FilaCruda,
	FormatoLote,
	formatoPorNombre,
	parsearArchivo,
} from "./hla-archivo.parser"
import {
	AleloParseado,
	LOCI_MINIMOS,
	LOCI_VALIDOS,
	Locus,
	interpretacionPrincipal,
	parseAllele,
	parseGlString,
	tryParseAllele,
} from "./hla-parser.service"

/**
 * Ingesta de tipificaciones por lotes.
 *
 * **Dos fases, y esa es la decisión de diseño central:**
 *
 * 1. *Validación en seco.* Se recorre el archivo completo sin escribir nada,
 *    acumulando errores por fila.
 * 2. *Escritura transaccional.* Solo si la validación pasa. Todo o nada.
 *
 * Escribir a medida que se valida dejaría lotes a medio cargar cuando la fila
 * 4,800 de 5,000 resulta inválida, y reconstruir ese estado a mano es mucho más
 * caro que rechazar el archivo entero y pedir uno corregido.
 *
 * La idempotencia va por hash del archivo: reintentar la misma carga tras un
 * corte de red no duplica nada.
 */

const METODOS_VALIDOS = ["NGS", "SSO", "SSP", "SBT", "OTRO"] as const
type MetodoValido = (typeof METODOS_VALIDOS)[number]

export interface ErrorFila {
	linea: number
	codigo_registro?: string
	locus?: string
	campo?: string
	mensaje: string
}

export interface ResultadoValidacion {
	valido: boolean
	totalFilas: number
	filasValidas: number
	errores: ErrorFila[]
	/** Códigos de registro distintos que aparecen en el archivo */
	donadoresAfectados: string[]
}

interface FilaPreparada {
	linea: number
	codigo_registro: string
	locus: Locus
	alelo1: AleloParseado
	alelo2: AleloParseado
	gl_string: string | null
	resolucion: "baja" | "alta" | "alelica"
	/* Ya validado contra METODOS_VALIDOS en la fase de validación en seco. */
	metodo: MetodoValido
	laboratorio: string | null
	fecha_tipificacion: string
}

const hashArchivo = (buffer: Buffer): string =>
	createHash("sha256").update(buffer).digest("hex")

/** Fecha en `AAAA-MM-DD`; tolera `DD/MM/AAAA`, que es lo que exporta Excel. */
function normalizarFecha(valor: string | undefined): string | null {
	const texto = String(valor ?? "").trim()
	if (!texto) return null

	if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto

	const barras = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
	if (barras) {
		const [, dia, mes, anio] = barras
		return `${anio}-${mes!.padStart(2, "0")}-${dia!.padStart(2, "0")}`
	}
	return null
}

class HlaIngestaService {
	constructor() {
		this.validar = this.validar.bind(this)
		this.procesar = this.procesar.bind(this)
		this.perfilPorCodigo = this.perfilPorCodigo.bind(this)
		this.capturaManual = this.capturaManual.bind(this)
	}

	/**
	 * Fase 1 — validación en seco. No escribe nada.
	 *
	 * Se expone públicamente para poder previsualizar un archivo antes de
	 * comprometerlo.
	 */
	async validar(filas: FilaCruda[]): Promise<ResultadoValidacion & { preparadas: FilaPreparada[] }> {
		const errores: ErrorFila[] = []
		const preparadas: FilaPreparada[] = []

		// Se consultan los donadores de una vez y no fila por fila: 5,000 filas
		// serían 5,000 consultas.
		const codigos = [...new Set(filas.map((f) => f.codigo_registro.trim()).filter(Boolean))]
		const donadores = await db.RV_DONADOR.findAll({
			where: { codigo_registro: { [Op.in]: codigos } },
			attributes: ["codigo_registro", "estatus", "activo", "ciclo_dato"],
			raw: true,
		})
		const porCodigo = new Map(donadores.map((d) => [d.codigo_registro, d]))

		// Un mismo locus dos veces para el mismo donador dentro del archivo es
		// una contradicción: no se puede saber cuál vale.
		const vistos = new Set<string>()

		for (const fila of filas) {
			const codigo = fila.codigo_registro.trim()
			const contexto = { linea: fila.linea, codigo_registro: codigo, locus: fila.locus }

			if (!codigo) {
				errores.push({ ...contexto, campo: "codigo_registro", mensaje: "Falta el código de registro" })
				continue
			}

			const donador = porCodigo.get(codigo)
			if (!donador) {
				errores.push({
					...contexto,
					campo: "codigo_registro",
					mensaje: `No existe un donador con el código ${codigo}`,
				})
				continue
			}
			if (!donador.activo || donador.ciclo_dato !== "activo") {
				errores.push({
					...contexto,
					campo: "codigo_registro",
					mensaje: `El donador ${codigo} no está activo (${donador.ciclo_dato})`,
				})
				continue
			}
			// Cargar el perfil genético de alguien que nunca firmó el
			// consentimiento sería tratar datos sensibles sin base legal.
			if (!["elegible", "tipificado", "disponible"].includes(donador.estatus)) {
				errores.push({
					...contexto,
					campo: "codigo_registro",
					mensaje: `El donador ${codigo} está en estatus "${donador.estatus}"; debe ser elegible antes de cargar su tipificación`,
				})
				continue
			}

			// --- Locus ---
			const locusNormalizado = fila.locus.trim().toUpperCase().replace(/^HLA-/, "")
			if (!(LOCI_VALIDOS as readonly string[]).includes(locusNormalizado)) {
				errores.push({
					...contexto,
					campo: "locus",
					mensaje: `Locus no admitido: "${fila.locus}". Válidos: ${LOCI_VALIDOS.join(", ")}`,
				})
				continue
			}
			const locus = locusNormalizado as Locus

			const clave = `${codigo}|${locus}`
			if (vistos.has(clave)) {
				errores.push({
					...contexto,
					mensaje: `El locus ${locus} aparece más de una vez para el donador ${codigo}`,
				})
				continue
			}
			vistos.add(clave)

			// --- Alelos ---
			// La GL String tiene prioridad: es la que preserva la ambigüedad.
			let alelo1: AleloParseado | null = null
			let alelo2: AleloParseado | null = null
			let glString: string | null = null

			if (fila.gl_string) {
				try {
					const gl = parseGlString(fila.gl_string)
					const principal = interpretacionPrincipal(gl, locus)
					if (!principal) {
						errores.push({
							...contexto,
							campo: "gl_string",
							mensaje: `La GL String no contiene el locus ${locus}`,
						})
						continue
					}
					alelo1 = principal.alelo1
					alelo2 = principal.alelo2
					glString = fila.gl_string.trim()
				} catch (error) {
					errores.push({
						...contexto,
						campo: "gl_string",
						mensaje: error instanceof Error ? error.message : "GL String inválida",
					})
					continue
				}
			} else {
				const parseado1 = tryParseAllele(fila.alelo_1)
				const parseado2 = tryParseAllele(fila.alelo_2 || fila.alelo_1)

				if (!parseado1) {
					errores.push({
						...contexto,
						campo: "alelo_1",
						mensaje: `Alelo 1 con nomenclatura inválida: "${fila.alelo_1}"`,
					})
					continue
				}
				if (!parseado2) {
					errores.push({
						...contexto,
						campo: "alelo_2",
						mensaje: `Alelo 2 con nomenclatura inválida: "${fila.alelo_2}"`,
					})
					continue
				}
				alelo1 = parseado1
				alelo2 = parseado2
			}

			if (alelo1.locus !== locus || alelo2.locus !== locus) {
				errores.push({
					...contexto,
					mensaje: `Los alelos (${alelo1.locus}, ${alelo2.locus}) no corresponden al locus declarado (${locus})`,
				})
				continue
			}

			// La resolución del par es la del alelo menos resuelto: un par
			// 02:01 / 02 no puede tratarse como alta resolución.
			const resolucion =
				alelo1.resolucion === "baja" || alelo2.resolucion === "baja"
					? "baja"
					: alelo1.resolucion === "alta" || alelo2.resolucion === "alta"
						? "alta"
						: "alelica"

			// `ck_rv_hla_proteina` exige el campo 2 si la resolución no es baja.
			if (resolucion !== "baja" && (!alelo1.proteina || !alelo2.proteina)) {
				errores.push({
					...contexto,
					mensaje: "Resolución alta declarada pero falta el campo 2 en alguno de los alelos",
				})
				continue
			}

			// --- Método y fecha ---
			const metodo = (fila.metodo ?? "NGS").trim().toUpperCase()
			if (!(METODOS_VALIDOS as readonly string[]).includes(metodo)) {
				errores.push({
					...contexto,
					campo: "metodo",
					mensaje: `Método no admitido: "${fila.metodo}". Válidos: ${METODOS_VALIDOS.join(", ")}`,
				})
				continue
			}

			const fecha = normalizarFecha(fila.fecha) ?? new Date().toISOString().slice(0, 10)

			preparadas.push({
				linea: fila.linea,
				codigo_registro: codigo,
				locus,
				alelo1,
				alelo2,
				gl_string: glString,
				resolucion,
				metodo: metodo as MetodoValido,
				laboratorio: fila.laboratorio?.trim() || null,
				fecha_tipificacion: fecha,
			})
		}

		return {
			valido: errores.length === 0,
			totalFilas: filas.length,
			filasValidas: preparadas.length,
			errores,
			donadoresAfectados: [...new Set(preparadas.map((f) => f.codigo_registro))],
			preparadas,
		}
	}

	/**
	 * Fase 2 — procesa un archivo completo.
	 *
	 * Si la validación falla, el lote queda registrado como `fallido` con su log
	 * de errores y **no se escribe ninguna tipificación**.
	 */
	async procesar(opciones: {
		buffer: Buffer
		nombreArchivo: string
		usuarioId?: number | null
		formato?: FormatoLote
	}) {
		const { buffer, nombreArchivo, usuarioId = null } = opciones
		const formato = opciones.formato ?? formatoPorNombre(nombreArchivo)
		const hash = hashArchivo(buffer)

		// Idempotencia: el mismo archivo no se procesa dos veces.
		const previo = await db.RV_LOTE_TIPIFICACION.findOne({
			where: { hash_archivo: hash },
			attributes: ["id", "estatus", "nombre_archivo"],
			raw: true,
		})
		if (previo) throw new Error(`Batch already processed:${previo.id}`)

		const lote = await db.RV_LOTE_TIPIFICACION.create({
			nombre_archivo: nombreArchivo,
			formato,
			hash_archivo: hash,
			estatus: "validando",
			usuario_id: usuarioId,
		})

		let filas: FilaCruda[]
		try {
			filas = parsearArchivo(buffer, formato)
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : "Archivo ilegible"
			await db.RV_LOTE_TIPIFICACION.update(
				{
					estatus: "fallido",
					total_registros: 0,
					errores: 1,
					log: [{ linea: 0, mensaje }],
					procesado_en: new Date(),
				},
				{ where: { id: lote.id } },
			)
			throw new Error(`File unreadable:${mensaje}`)
		}

		const validacion = await this.validar(filas)

		await db.RV_LOTE_TIPIFICACION.update(
			{ total_registros: validacion.totalFilas },
			{ where: { id: lote.id } },
		)

		if (!validacion.valido) {
			await db.RV_LOTE_TIPIFICACION.update(
				{
					estatus: "fallido",
					procesados: 0,
					errores: validacion.errores.length,
					log: validacion.errores,
					procesado_en: new Date(),
				},
				{ where: { id: lote.id } },
			)

			return {
				lote_id: lote.id,
				estatus: "fallido" as const,
				total_registros: validacion.totalFilas,
				procesados: 0,
				errores: validacion.errores.length,
				detalle_errores: validacion.errores,
				donadores_actualizados: [] as string[],
			}
		}

		// --- Escritura transaccional: todo o nada -----------------------------
		await db.RV_LOTE_TIPIFICACION.update({ estatus: "procesando" }, { where: { id: lote.id } })

		const actualizados = await sequelize.transaction(async (transaction: Transaction) => {
			for (const fila of validacion.preparadas) {
				// Recargar un locus ya cargado sustituye la versión anterior: la
				// nueva tipificación es la vigente. El índice único parcial sobre
				// (codigo_registro, locus) lo exige.
				await db.RV_DONADOR_HLA.destroy({
					where: { codigo_registro: fila.codigo_registro, locus: fila.locus },
					transaction,
				})

				await db.RV_DONADOR_HLA.create(
					{
						codigo_registro: fila.codigo_registro,
						locus: fila.locus,
						alelo_1_grupo: fila.alelo1.grupo,
						alelo_1_proteina: fila.alelo1.proteina,
						alelo_2_grupo: fila.alelo2.grupo,
						alelo_2_proteina: fila.alelo2.proteina,
						alelo_1_raw: fila.alelo1.canonico,
						alelo_2_raw: fila.alelo2.canonico,
						gl_string: fila.gl_string,
						resolucion: fila.resolucion,
						metodo: fila.metodo,
						laboratorio: fila.laboratorio,
						lote_id: lote.id,
						fecha_tipificacion: fila.fecha_tipificacion,
					},
					{ transaction },
				)
			}

			// Al completar los cinco loci del criterio 10/10, el donador avanza.
			const avanzados: string[] = []
			for (const codigo of validacion.donadoresAfectados) {
				const perfiles = await db.RV_DONADOR_HLA.findAll({
					where: { codigo_registro: codigo },
					attributes: ["locus"],
					transaction,
					raw: true,
				})
				const loci = new Set(perfiles.map((p) => p.locus))
				const completo = LOCI_MINIMOS.every((locus) => loci.has(locus))

				if (completo) {
					await db.RV_DONADOR.update(
						{ estatus: "disponible" },
						{ where: { codigo_registro: codigo, estatus: ["elegible", "tipificado"] }, transaction },
					)
					avanzados.push(codigo)
				} else {
					await db.RV_DONADOR.update(
						{ estatus: "tipificado" },
						{ where: { codigo_registro: codigo, estatus: "elegible" }, transaction },
					)
				}
			}

			return avanzados
		})

		await db.RV_LOTE_TIPIFICACION.update(
			{
				estatus: "completado",
				procesados: validacion.filasValidas,
				errores: 0,
				log: [],
				procesado_en: new Date(),
			},
			{ where: { id: lote.id } },
		)

		await registrarAuditoria({
			usuarioId,
			accion: "ingesta_hla",
			entidad: "rv_lote_tipificacion",
			entidadId: lote.id,
			datosDespues: {
				nombre_archivo: nombreArchivo,
				formato,
				procesados: validacion.filasValidas,
				donadores: validacion.donadoresAfectados.length,
			},
		})

		return {
			lote_id: lote.id,
			estatus: "completado" as const,
			total_registros: validacion.totalFilas,
			procesados: validacion.filasValidas,
			errores: 0,
			detalle_errores: [] as ErrorFila[],
			donadores_actualizados: actualizados,
		}
	}

	/** Perfil HLA de un donador. Solo datos genéticos: nunca identidad. */
	async perfilPorCodigo(codigo: string) {
		const perfiles = await db.RV_DONADOR_HLA.findAll({
			where: { codigo_registro: codigo },
			attributes: [
				"locus",
				"alelo_1_raw",
				"alelo_2_raw",
				"gl_string",
				"resolucion",
				"metodo",
				"laboratorio",
				"fecha_tipificacion",
				"disponible",
			],
			order: [["locus", "ASC"]],
			raw: true,
		})

		const loci = new Set(perfiles.map((p) => p.locus))
		return {
			codigo_registro: codigo,
			total_loci: perfiles.length,
			completo_10_10: LOCI_MINIMOS.every((locus) => loci.has(locus)),
			loci_faltantes: LOCI_MINIMOS.filter((locus) => !loci.has(locus)),
			perfiles,
		}
	}

	/** Captura manual de un locus, para corregir o completar sin subir archivo. */
	async capturaManual(entrada: {
		codigo: string
		locus: string
		alelo_1: string
		alelo_2: string
		gl_string?: string
		metodo?: string
		laboratorio?: string
		fecha?: string
		usuarioId?: number | null
	}) {
		const resultado = await this.validar([
			{
				linea: 1,
				codigo_registro: entrada.codigo,
				locus: entrada.locus,
				alelo_1: entrada.alelo_1,
				alelo_2: entrada.alelo_2,
				gl_string: entrada.gl_string,
				metodo: entrada.metodo,
				laboratorio: entrada.laboratorio,
				fecha: entrada.fecha,
			},
		])

		if (!resultado.valido) {
			throw new Error(`Validation failed:${resultado.errores[0]?.mensaje ?? "datos inválidos"}`)
		}

		const fila = resultado.preparadas[0]!

		await sequelize.transaction(async (transaction: Transaction) => {
			await db.RV_DONADOR_HLA.destroy({
				where: { codigo_registro: fila.codigo_registro, locus: fila.locus },
				transaction,
			})
			await db.RV_DONADOR_HLA.create(
				{
					codigo_registro: fila.codigo_registro,
					locus: fila.locus,
					alelo_1_grupo: fila.alelo1.grupo,
					alelo_1_proteina: fila.alelo1.proteina,
					alelo_2_grupo: fila.alelo2.grupo,
					alelo_2_proteina: fila.alelo2.proteina,
					alelo_1_raw: fila.alelo1.canonico,
					alelo_2_raw: fila.alelo2.canonico,
					gl_string: fila.gl_string,
					resolucion: fila.resolucion,
					metodo: fila.metodo,
					laboratorio: fila.laboratorio,
					fecha_tipificacion: fila.fecha_tipificacion,
				},
				{ transaction },
			)
		})

		await registrarAuditoria({
			usuarioId: entrada.usuarioId ?? null,
			accion: "captura_hla_manual",
			entidad: "rv_donador_hla",
			entidadId: fila.codigo_registro,
			datosDespues: { locus: fila.locus, alelo_1: fila.alelo1.canonico, alelo_2: fila.alelo2.canonico },
		})

		return this.perfilPorCodigo(fila.codigo_registro)
	}
}

export default new HlaIngestaService()
export { parseAllele }
