import { QueryTypes } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import {
	AleloParseado,
	Locus,
	parseAllele,
	tryParseAllele,
} from "@/modules/hla/services/hla-parser.service"

/**
 * Motor de compatibilidad HLA.
 *
 * **No devuelve un booleano compatible/incompatible.** Devuelve una lista
 * ordenada por grado de coincidencia con el detalle de en qué locus está cada
 * discordancia, para que el equipo clínico decida. Es una herramienta de apoyo
 * a la decisión, nunca un sustituto del criterio médico.
 *
 * ## Seudonimización
 *
 * El scoring consulta **exclusivamente** `rv_donador_hla` y devuelve códigos de
 * registro. No hace `JOIN` contra datos personales.
 *
 * > ⚠️ **Tensión de diseño que conviene conocer.** El plan pide que el
 * > resultado incluya la edad y el sexo del donador —la edad es un factor
 * > pronóstico real y el criterio de desempate estándar— pero esos datos viven
 * > en `rv_donador`. Se resuelve con un **cruce explícito, posterior y
 * > acotado**: `enriquecerParaOrdenamiento()` consulta solo la edad calculada y
 * > el sexo, solo de los finalistas ya seleccionados, nunca durante la
 * > búsqueda. La fecha de nacimiento no sale de la base.
 * >
 * > Aun así, edad + sexo + perfil HLA completo es un conjunto cuasi-
 * > identificador. La protección real sigue siendo el permiso `donador:reveal`
 * > y su registro en `rv_revelacion`. **Marcado para la revisión de seguridad
 * > del Sprint 8.**
 */

export type CriterioBusqueda = "8/8" | "10/10" | "12/12"

/** Cómo se comparó un locus. Viaja en la respuesta porque cambia la conducta clínica. */
export type TipoCoincidencia = "alelica" | "alta" | "potencial"

export interface DetalleLocus {
	locus: Locus
	/** 0, 1 o 2 alelos coincidentes */
	match: 0 | 1 | 2
	tipo: TipoCoincidencia
	paciente: [string, string]
	donador: [string, string]
	mismatch?: { paciente: string; donador: string }
}

export interface ResultadoDonador {
	codigo_registro: string
	grado: string
	puntaje: number
	maximo: number
	detalle: DetalleLocus[]
	/** TRUE si algún locus se comparó a baja resolución */
	requiere_confirmacion: boolean
	edad_donador: number | null
	sexo_donador: number | null
	fecha_tipificacion: string | null
}

export interface HlaPaciente {
	[locus: string]: string[]
}

/** Loci de cada criterio, leídos del catálogo para no fijarlos en código. */
async function lociDelCriterio(criterio: CriterioBusqueda): Promise<Locus[]> {
	const columna =
		criterio === "8/8" ? "requerido_8_8" : criterio === "10/10" ? "requerido_10_10" : "requerido_12_12"

	const filas = await db.RV_CAT_LOCUS_HLA.findAll({
		where: { [columna]: true, activo: true },
		attributes: ["clave", "orden"],
		order: [["orden", "ASC"]],
		raw: true,
	})
	return filas.map((fila) => fila.clave as Locus)
}

/**
 * ¿Son el mismo alelo?
 *
 * La comparación se hace **al nivel de resolución más bajo disponible entre
 * ambos**. Si el paciente trae `A*02:01` y el donador solo `A*02`, se compara
 * por grupo alélico y el resultado es una coincidencia *potencial*: podría no
 * sostenerse al retipificar. Tratarla como definitiva sería el error más grave
 * que puede cometer este motor.
 *
 * Un alelo nulo (sufijo `N`) no se expresa en la superficie celular, así que no
 * se considera equivalente a uno expresado con el mismo nombre. Es una postura
 * conservadora: subreporta coincidencias en vez de sobrerreportarlas, que es la
 * dirección segura del error.
 */
export function sameAllele(
	a: AleloParseado,
	b: AleloParseado,
): { igual: boolean; nivel: "alelica" | "alta" | "potencial" } {
	if (a.locus !== b.locus) return { igual: false, nivel: "alta" }

	// Diferencia de expresión: uno se expresa y el otro no.
	if ((a.sufijo === "N") !== (b.sufijo === "N")) {
		return { igual: false, nivel: a.proteina && b.proteina ? "alta" : "potencial" }
	}

	// Baja resolución en cualquiera de los dos → solo se puede comparar el grupo.
	if (!a.proteina || !b.proteina) {
		return { igual: a.grupo === b.grupo, nivel: "potencial" }
	}

	const igual = a.grupo === b.grupo && a.proteina === b.proteina
	// Con tres o más campos en ambos, la comparación es alélica; con dos, alta.
	// En ambos casos el estándar de búsqueda de donador no emparentado compara
	// los dos primeros campos, así que el nivel solo describe la certeza.
	const nivel = a.campo3 && b.campo3 ? "alelica" : "alta"
	return { igual, nivel }
}

/**
 * Cuenta coincidencias en un locus con **emparejamiento óptimo**.
 *
 * No es posicional: `A*02:01 + A*11:01` coincide plenamente con
 * `A*11:01 + A*02:01`. Consumir el alelo del donador al emparejarlo evita el
 * doble conteo — sin eso, un paciente homocigoto `A*02:01 + A*02:01` contra un
 * donador heterocigoto `A*02:01 + A*11:01` puntuaría 2 cuando debe puntuar 1.
 */
export function matchLocus(
	paciente: [AleloParseado, AleloParseado],
	donador: [AleloParseado, AleloParseado],
): { match: 0 | 1 | 2; nivel: TipoCoincidencia; mismatch?: { paciente: string; donador: string } } {
	const disponibles: (AleloParseado | null)[] = [...donador]
	let puntaje = 0
	let nivelMasBajo: TipoCoincidencia = "alelica"
	const sinPareja: AleloParseado[] = []

	const degradar = (nivel: TipoCoincidencia) => {
		const orden: TipoCoincidencia[] = ["alelica", "alta", "potencial"]
		if (orden.indexOf(nivel) > orden.indexOf(nivelMasBajo)) nivelMasBajo = nivel
	}

	for (const aleloPaciente of paciente) {
		let emparejado = false

		for (let i = 0; i < disponibles.length; i++) {
			const candidato = disponibles[i]
			if (!candidato) continue

			const comparacion = sameAllele(aleloPaciente, candidato)
			if (comparacion.igual) {
				puntaje++
				degradar(comparacion.nivel)
				disponibles[i] = null
				emparejado = true
				break
			}
		}

		if (!emparejado) sinPareja.push(aleloPaciente)
	}

	// Si algún alelo del paciente quedó sin pareja, la comparación se hizo al
	// nivel más bajo presente en el locus: hay que reportarlo igual.
	if (sinPareja.length > 0) {
		const todos = [...paciente, ...donador]
		if (todos.some((alelo) => !alelo.proteina)) degradar("potencial")
	}

	const restante = disponibles.find((alelo): alelo is AleloParseado => alelo !== null)
	const mismatch =
		sinPareja.length > 0 && restante
			? { paciente: sinPareja[0]!.canonico, donador: restante.canonico }
			: undefined

	return { match: puntaje as 0 | 1 | 2, nivel: nivelMasBajo, mismatch }
}

interface PerfilDonador {
	codigo_registro: string
	locus: string
	alelo_1_raw: string
	alelo_2_raw: string
	fecha_tipificacion: string
}

/**
 * Prefiltro en SQL.
 *
 * Trae solo donadores que coincidan en al menos un alelo de **A** y uno de
 * **DRB1**. Descarta la mayor parte del padrón antes de puntuar en memoria, y
 * usa los índices parciales `ix_rv_hla_match_a1` / `ix_rv_hla_match_a2`, que
 * solo indexan filas vigentes y disponibles.
 *
 * Un donador 10/10 real siempre coincide en A y en DRB1, así que el prefiltro
 * no puede descartar un candidato válido para los criterios que interesan.
 */
async function prefiltrar(hlaPaciente: HlaPaciente): Promise<string[]> {
	const grupos = (locus: string): { grupo: string; proteina: string | null }[] =>
		(hlaPaciente[locus] ?? [])
			.map((texto) => tryParseAllele(`${locus}*${texto.replace(/^.*\*/, "")}`))
			.filter((alelo): alelo is AleloParseado => alelo !== null)
			.map((alelo) => ({ grupo: alelo.grupo, proteina: alelo.proteina }))

	const gruposA = grupos("A")
	const gruposDrb1 = grupos("DRB1")

	// Sin A o sin DRB1 no hay prefiltro posible: se puntúa contra todo el
	// padrón disponible. Es más lento pero correcto.
	if (gruposA.length === 0 || gruposDrb1.length === 0) {
		const todos = await sequelize.query<{ codigo_registro: string }>(
			`SELECT DISTINCT codigo_registro FROM rv_donador_hla
			  WHERE deletedAt IS NULL AND disponible = 1`,
			{ type: QueryTypes.SELECT },
		)
		return todos.map((fila) => fila.codigo_registro)
	}

	const condicionLocus = (locus: string, valores: { grupo: string; proteina: string | null }[]) => {
		const condiciones = valores.map(
			(_, indice) =>
				`(alelo_1_grupo = :g${locus}${indice} OR alelo_2_grupo = :g${locus}${indice})`,
		)
		return `SELECT codigo_registro FROM rv_donador_hla
		         WHERE locus = '${locus}' AND deletedAt IS NULL AND disponible = 1
		           AND (${condiciones.join(" OR ")})`
	}

	const parametros: Record<string, string> = {}
	gruposA.forEach((valor, indice) => (parametros[`gA${indice}`] = valor.grupo))
	gruposDrb1.forEach((valor, indice) => (parametros[`gDRB1${indice}`] = valor.grupo))

	const filas = await sequelize.query<{ codigo_registro: string }>(
		`${condicionLocus("A", gruposA)}
		 INTERSECT
		 ${condicionLocus("DRB1", gruposDrb1)}`,
		{ type: QueryTypes.SELECT, replacements: parametros },
	)

	return filas.map((fila) => fila.codigo_registro)
}

/**
 * Ejecuta una consulta con `IN (:lista)` en tandas. Sequelize interpola los
 * valores en el texto de la consulta; con miles de candidatos el `IN` deja de
 * ser razonable para SQL Server, así que se parte en lotes.
 */
async function porLotes<T>(
	valores: string[],
	consulta: (lote: string[]) => Promise<T[]>,
	tamano = 1000,
): Promise<T[]> {
	const resultado: T[] = []
	for (let i = 0; i < valores.length; i += tamano) {
		resultado.push(...(await consulta(valores.slice(i, i + tamano))))
	}
	return resultado
}

/** Perfiles HLA vigentes y disponibles de los candidatos, para los loci del criterio. */
export async function cargarPerfiles(candidatos: string[], loci: string[]): Promise<PerfilDonador[]> {
	return porLotes(candidatos, (lote) =>
		sequelize.query<PerfilDonador>(
			`SELECT codigo_registro, locus, alelo_1_raw, alelo_2_raw, fecha_tipificacion
			   FROM rv_donador_hla
			  WHERE codigo_registro IN (:codigos)
			    AND locus IN (:loci)
			    AND deletedAt IS NULL
			    AND disponible = 1`,
			{ type: QueryTypes.SELECT, replacements: { codigos: lote, loci } },
		),
	)
}

/**
 * Cruce mínimo y explícito contra `rv_donador` para el desempate clínico.
 *
 * Solo se ejecuta sobre los finalistas ya seleccionados y solo trae la **edad
 * calculada** y el sexo. La fecha de nacimiento no sale de la base.
 */
export async function enriquecerParaOrdenamiento(
	codigos: string[],
): Promise<Map<string, { edad: number | null; sexo: number | null }>> {
	if (codigos.length === 0) return new Map()

	const filas = await porLotes(codigos, (lote) =>
		sequelize.query<{
			codigo_registro: string
			edad: number | null
			sexo_id: number | null
		}>(
			// SQL Server no tiene age(): DATEDIFF(YEAR) cuenta cambios de año calendario,
			// así que se resta uno si el cumpleaños de este año aún no llega.
			`SELECT codigo_registro,
			        DATEDIFF(YEAR, fecha_nacimiento, GETDATE())
			          - CASE WHEN DATEADD(YEAR, DATEDIFF(YEAR, fecha_nacimiento, GETDATE()), fecha_nacimiento) > CAST(GETDATE() AS date)
			                 THEN 1 ELSE 0 END AS edad,
			        sexo_id
			   FROM rv_donador
			  WHERE codigo_registro IN (:codigos)
			    AND deletedAt IS NULL`,
			{ type: QueryTypes.SELECT, replacements: { codigos: lote } },
		),
	)

	return new Map(filas.map((fila) => [fila.codigo_registro, { edad: fila.edad, sexo: fila.sexo_id }]))
}

class MatchingService {
	constructor() {
		this.buscar = this.buscar.bind(this)
	}

	/**
	 * Busca donadores compatibles con el HLA de un paciente.
	 *
	 * @param hlaPaciente `{ "A": ["02:01","11:01"], "B": [...] }`
	 * @param criterio 8/8, 10/10 o 12/12
	 * @param puntajeMinimo puntaje por debajo del cual no se devuelve el donador
	 */
	async buscar(opciones: {
		hlaPaciente: HlaPaciente
		criterio: CriterioBusqueda
		puntajeMinimo?: number
		limite?: number
	}): Promise<{ resultados: ResultadoDonador[]; duracionMs: number; evaluados: number }> {
		const inicio = Date.now()
		const { hlaPaciente, criterio } = opciones
		const limite = Math.min(opciones.limite ?? 100, 500)

		const loci = await lociDelCriterio(criterio)
		const maximo = loci.length * 2
		const puntajeMinimo = opciones.puntajeMinimo ?? maximo - 2

		// --- El HLA del paciente se parsea una sola vez -----------------------
		const pacienteParseado = new Map<Locus, [AleloParseado, AleloParseado]>()
		for (const locus of loci) {
			const valores = hlaPaciente[locus]
			if (!valores || valores.length === 0) continue

			const alelos = valores
				.slice(0, 2)
				.map((texto) => {
					// Se admite "02:01" a secas o "A*02:01" completo.
					const conLocus = /\*/.test(texto) ? texto : `${locus}*${texto}`
					return tryParseAllele(conLocus)
				})
				.filter((alelo): alelo is AleloParseado => alelo !== null)

			if (alelos.length === 0) continue
			// Un solo alelo capturado se interpreta homocigoto.
			pacienteParseado.set(locus, [alelos[0]!, alelos[1] ?? alelos[0]!])
		}

		if (pacienteParseado.size === 0) throw new Error("Patient HLA empty")

		// --- Prefiltro + carga de perfiles ------------------------------------
		const candidatos = await prefiltrar(hlaPaciente)
		if (candidatos.length === 0) {
			return { resultados: [], duracionMs: Date.now() - inicio, evaluados: 0 }
		}

		const perfiles = await cargarPerfiles(candidatos, loci)

		const porDonador = new Map<string, PerfilDonador[]>()
		for (const perfil of perfiles) {
			const lista = porDonador.get(perfil.codigo_registro) ?? []
			lista.push(perfil)
			porDonador.set(perfil.codigo_registro, lista)
		}

		// --- Scoring en memoria ------------------------------------------------
		const resultados: ResultadoDonador[] = []

		for (const [codigo, perfilesDonador] of porDonador) {
			const porLocus = new Map(perfilesDonador.map((p) => [p.locus, p]))

			// Un donador al que le falte un locus del criterio no puede evaluarse
			// contra ese criterio: se descarta en vez de puntuarlo como mismatch,
			// que daría a entender que se comparó y no coincidió.
			const completo = loci.every((locus) => porLocus.has(locus))
			if (!completo) continue

			const detalle: DetalleLocus[] = []
			let puntaje = 0
			let requiereConfirmacion = false

			for (const locus of loci) {
				const alelosPaciente = pacienteParseado.get(locus)
				const perfil = porLocus.get(locus)
				if (!alelosPaciente || !perfil) continue

				const donador1 = tryParseAllele(perfil.alelo_1_raw)
				const donador2 = tryParseAllele(perfil.alelo_2_raw)
				if (!donador1 || !donador2) continue

				const resultado = matchLocus(alelosPaciente, [donador1, donador2])
				puntaje += resultado.match
				if (resultado.nivel === "potencial") requiereConfirmacion = true

				detalle.push({
					locus,
					match: resultado.match,
					tipo: resultado.nivel,
					paciente: [alelosPaciente[0].canonico, alelosPaciente[1].canonico],
					donador: [donador1.canonico, donador2.canonico],
					...(resultado.mismatch ? { mismatch: resultado.mismatch } : {}),
				})
			}

			if (puntaje < puntajeMinimo) continue

			const fechas = perfilesDonador
				.map((p) => p.fecha_tipificacion)
				.filter(Boolean)
				.sort()

			resultados.push({
				codigo_registro: codigo,
				grado: `${puntaje}/${maximo}`,
				puntaje,
				maximo,
				detalle,
				requiere_confirmacion: requiereConfirmacion,
				edad_donador: null,
				sexo_donador: null,
				fecha_tipificacion: fechas[fechas.length - 1] ?? null,
			})
		}

		// --- Enriquecimiento y ordenamiento -----------------------------------
		const datos = await enriquecerParaOrdenamiento(resultados.map((r) => r.codigo_registro))
		for (const resultado of resultados) {
			const extra = datos.get(resultado.codigo_registro)
			resultado.edad_donador = extra?.edad ?? null
			resultado.sexo_donador = extra?.sexo ?? null
		}

		/**
		 * Orden clínico: puntaje → certeza de la coincidencia → menor edad →
		 * tipificación más reciente. La edad es criterio de desempate porque los
		 * donadores jóvenes se asocian a mejor pronóstico del trasplante.
		 */
		resultados.sort((a, b) => {
			if (b.puntaje !== a.puntaje) return b.puntaje - a.puntaje
			if (a.requiere_confirmacion !== b.requiere_confirmacion) {
				return a.requiere_confirmacion ? 1 : -1
			}
			const edadA = a.edad_donador ?? 999
			const edadB = b.edad_donador ?? 999
			if (edadA !== edadB) return edadA - edadB
			return (b.fecha_tipificacion ?? "").localeCompare(a.fecha_tipificacion ?? "")
		})

		return {
			resultados: resultados.slice(0, limite),
			duracionMs: Date.now() - inicio,
			evaluados: porDonador.size,
		}
	}
}

export default new MatchingService()
export { parseAllele }
