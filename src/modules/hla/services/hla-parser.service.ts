/**
 * Parser y validador de nomenclatura HLA.
 *
 * Implementa el estándar del *WHO Nomenclature Committee for Factors of the HLA
 * System*:
 *
 * ```
 * HLA-A*02:01:01:02L
 *     │  │  │  │  │ └── sufijo opcional (N nulo, L baja expresión, S soluble…)
 *     │  │  │  │  └──── campo 4: variación en región no codificante
 *     │  │  │  └─────── campo 3: sustitución sinónima
 *     │  │  └────────── campo 2: proteína específica   ← resolución ALTA
 *     │  └───────────── campo 1: grupo alélico         ← resolución BAJA
 *     └──────────────── locus
 * ```
 *
 * El parser es **tolerante en la entrada y estricto en la salida**: acepta las
 * variantes que producen los distintos laboratorios (con o sin `HLA-`, con o
 * sin `*`, con espacios) pero siempre devuelve la forma canónica. Sin esa
 * tolerancia, media ingesta se rechazaría por diferencias de formato que no
 * cambian el significado.
 */

/** Loci que admite `ck_rv_hla_locus` en la base de datos. */
export const LOCI_VALIDOS = [
	"A",
	"B",
	"C",
	"DRB1",
	"DQB1",
	"DPB1",
	"DRB3",
	"DRB4",
	"DRB5",
	"DQA1",
	"DPA1",
] as const

export type Locus = (typeof LOCI_VALIDOS)[number]

/** Los cinco loci que definen el criterio 10/10. */
export const LOCI_MINIMOS: Locus[] = ["A", "B", "C", "DRB1", "DQB1"]

export type Resolucion = "baja" | "alta" | "alelica"

/**
 * Sufijos de expresión del estándar.
 *
 * `N` importa clínicamente: un alelo nulo no se expresa, así que no cuenta como
 * coincidencia aunque el texto sea idéntico. El motor de compatibilidad
 * (Sprint 6) debe tratarlo distinto.
 */
export const SUFIJOS_VALIDOS = ["N", "L", "S", "Q", "C", "A"] as const
export type Sufijo = (typeof SUFIJOS_VALIDOS)[number]

export interface AleloParseado {
	locus: Locus
	/** Campo 1 — grupo alélico, normalizado a dos dígitos como mínimo */
	grupo: string
	/** Campo 2 — proteína. `null` en baja resolución */
	proteina: string | null
	campo3: string | null
	campo4: string | null
	sufijo: Sufijo | null
	resolucion: Resolucion
	/** Forma canónica: `A*02:01` */
	canonico: string
	/** Entrada original, sin tocar */
	raw: string
}

export class HlaParseError extends Error {
	constructor(
		message: string,
		public readonly entrada: string,
	) {
		super(message)
		this.name = "HlaParseError"
	}
}

/**
 * Estructura de un alelo. Cada campo es numérico salvo el sufijo.
 *
 * El campo 1 admite 2 o 3 dígitos: existen grupos por encima de 99
 * (`B*100`), y truncarlos a dos perdería información.
 */
const RE_ALELO =
	/^(?:HLA-)?([A-Z]{1,4}[0-9]?)\*?([0-9]{2,3})(?::([0-9]{2,3}))?(?::([0-9]{2,3}))?(?::([0-9]{2,3}))?([NLSQCA])?$/

const normalizarEntrada = (valor: string): string =>
	String(valor ?? "")
		.trim()
		.toUpperCase()
		.replace(/\s+/g, "")

/** Normaliza el nombre del locus a la forma del catálogo. */
const normalizarLocus = (crudo: string): Locus | null => {
	const limpio = crudo.toUpperCase()
	// `CW` es la forma serológica antigua de C (Cw6 → C*06).
	const equivalencias: Record<string, string> = { CW: "C", DR: "DRB1", DQ: "DQB1", DP: "DPB1" }
	const candidato = equivalencias[limpio] ?? limpio
	return (LOCI_VALIDOS as readonly string[]).includes(candidato) ? (candidato as Locus) : null
}

/**
 * Parsea un alelo individual.
 *
 * @throws {HlaParseError} si la cadena no corresponde a la nomenclatura.
 */
export function parseAllele(entrada: string): AleloParseado {
	const raw = String(entrada ?? "")
	const texto = normalizarEntrada(raw)

	if (texto.length === 0) throw new HlaParseError("Alelo vacío", raw)

	const coincidencia = texto.match(RE_ALELO)
	if (!coincidencia) {
		throw new HlaParseError(`No corresponde a la nomenclatura HLA: "${raw}"`, raw)
	}

	const [, locusCrudo, grupo, proteina, campo3, campo4, sufijo] = coincidencia

	const locus = normalizarLocus(locusCrudo!)
	if (!locus) {
		throw new HlaParseError(`Locus no reconocido: "${locusCrudo}"`, raw)
	}

	// Un campo 3 sin campo 2 —o un campo 4 sin campo 3— es una cadena
	// malformada, no una resolución intermedia.
	if (campo3 && !proteina) throw new HlaParseError(`Campo 3 sin campo 2: "${raw}"`, raw)
	if (campo4 && !campo3) throw new HlaParseError(`Campo 4 sin campo 3: "${raw}"`, raw)

	const resolucion: Resolucion = !proteina ? "baja" : campo3 ? "alelica" : "alta"

	const campos = [grupo, proteina, campo3, campo4].filter(Boolean) as string[]
	const canonico = `${locus}*${campos.join(":")}${sufijo ?? ""}`

	return {
		locus,
		grupo: grupo!,
		proteina: proteina ?? null,
		campo3: campo3 ?? null,
		campo4: campo4 ?? null,
		sufijo: (sufijo as Sufijo) ?? null,
		resolucion,
		canonico,
		raw,
	}
}

/** Igual que `parseAllele` pero devuelve `null` en vez de lanzar. */
export function tryParseAllele(entrada: string): AleloParseado | null {
	try {
		return parseAllele(entrada)
	} catch {
		return null
	}
}

export function getResolution(entrada: string): Resolucion {
	return parseAllele(entrada).resolucion
}

/**
 * Un alelo nulo (`N`) no se expresa en la superficie celular. Para el motor de
 * compatibilidad no es equivalente a un alelo expresado con el mismo nombre.
 */
export const esNulo = (alelo: AleloParseado): boolean => alelo.sufijo === "N"

// -----------------------------------------------------------------------------
// GL String
// -----------------------------------------------------------------------------

/**
 * Sintaxis *Genotype List*, de menor a mayor precedencia:
 *
 * | Símbolo | Significado |
 * |---|---|
 * | `^` | separa **loci** |
 * | `\|` | separa **genotipos** alternativos |
 * | `+`  | separa las dos **copias** del gen |
 * | `/`  | **ambigüedad** entre alelos |
 *
 * `A*01:01/A*01:02+A*02:01` significa: una copia es `01:01` **o** `01:02`, y la
 * otra es `02:01`. Preservar esa ambigüedad sin perder información es la razón
 * de que `rv_donador_hla.gl_string` exista.
 */
export interface GlCopia {
	/** Alelos ambiguos para esta copia; al menos uno */
	alelos: AleloParseado[]
}

export interface GlGenotipo {
	/** Copias del gen. Normalmente dos en un locus autosómico */
	copias: GlCopia[]
}

export interface GlLocus {
	locus: Locus
	/** Genotipos alternativos; normalmente uno */
	genotipos: GlGenotipo[]
}

export interface GlParseado {
	loci: GlLocus[]
	raw: string
}

/**
 * Parsea una GL String completa.
 *
 * @throws {HlaParseError} si algún alelo es inválido o los loci se mezclan
 *   dentro de un mismo segmento.
 */
export function parseGlString(entrada: string): GlParseado {
	const raw = String(entrada ?? "")
	const texto = normalizarEntrada(raw)

	if (texto.length === 0) throw new HlaParseError("GL String vacía", raw)

	const loci: GlLocus[] = []

	for (const segmentoLocus of texto.split("^")) {
		if (!segmentoLocus) continue

		const genotipos: GlGenotipo[] = []

		for (const segmentoGenotipo of segmentoLocus.split("|")) {
			if (!segmentoGenotipo) continue

			const copias: GlCopia[] = []

			for (const segmentoCopia of segmentoGenotipo.split("+")) {
				if (!segmentoCopia) continue

				const alelos = segmentoCopia
					.split("/")
					.filter(Boolean)
					.map((texto) => parseAllele(texto))

				if (alelos.length === 0) {
					throw new HlaParseError(`Copia sin alelos en "${segmentoCopia}"`, raw)
				}
				copias.push({ alelos })
			}

			if (copias.length === 0) {
				throw new HlaParseError(`Genotipo sin copias en "${segmentoGenotipo}"`, raw)
			}
			genotipos.push({ copias })
		}

		// Todos los alelos de un segmento deben pertenecer al mismo locus:
		// `A*01:01+B*07:02` es un error de captura, no una ambigüedad.
		const lociDelSegmento = new Set(
			genotipos.flatMap((g) => g.copias.flatMap((c) => c.alelos.map((a) => a.locus))),
		)
		if (lociDelSegmento.size !== 1) {
			throw new HlaParseError(
				`Un segmento mezcla varios loci (${[...lociDelSegmento].join(", ")}). Use "^" para separarlos`,
				raw,
			)
		}

		loci.push({ locus: [...lociDelSegmento][0] as Locus, genotipos })
	}

	if (loci.length === 0) throw new HlaParseError("GL String sin loci", raw)

	return { loci, raw }
}

/**
 * Reduce una GL String a las dos copias principales de un locus.
 *
 * `rv_donador_hla` guarda la **interpretación principal** en columnas
 * indexables —para que el motor de compatibilidad pueda buscar— y la GL String
 * completa en `gl_string` para no perder la ambigüedad. Esta función produce lo
 * primero: toma el primer genotipo y, de cada copia, el primer alelo.
 *
 * Elegir "el primero" es una convención, no una decisión clínica: la ambigüedad
 * real queda íntegra en `gl_string` y la coincidencia se marca como que
 * requiere confirmación.
 */
export function interpretacionPrincipal(gl: GlParseado, locus: Locus) {
	const entrada = gl.loci.find((l) => l.locus === locus)
	if (!entrada) return null

	const genotipo = entrada.genotipos[0]
	if (!genotipo) return null

	const alelo1 = genotipo.copias[0]?.alelos[0] ?? null
	// Homocigoto: si solo viene una copia, ambas son la misma.
	const alelo2 = genotipo.copias[1]?.alelos[0] ?? alelo1

	if (!alelo1 || !alelo2) return null

	const ambiguo = genotipo.copias.some((c) => c.alelos.length > 1) || entrada.genotipos.length > 1

	return { alelo1, alelo2, ambiguo }
}

// -----------------------------------------------------------------------------
// Validación contra el catálogo de referencia
// -----------------------------------------------------------------------------

export interface ResultadoValidacion {
	valido: boolean
	motivo?: string
	/** `false` cuando el catálogo local está vacío y no se pudo contrastar */
	verificado: boolean
}

/**
 * Contrasta un alelo contra `rv_alelo_referencia` (IMGT/HLA).
 *
 * **Si el catálogo está vacío no se rechaza nada**: se devuelve
 * `verificado: false`. Sembrar IMGT/HLA es un pendiente conocido, y bloquear
 * toda la ingesta por eso convertiría una carencia de datos en una falla de
 * sistema. Quien llame decide si exige `verificado`.
 */
export async function validateAgainstReference(
	entrada: string | AleloParseado,
): Promise<ResultadoValidacion> {
	const { default: db } = await import("@/config/db/redvida")

	let alelo: AleloParseado
	try {
		alelo = typeof entrada === "string" ? parseAllele(entrada) : entrada
	} catch (error) {
		return {
			valido: false,
			motivo: error instanceof Error ? error.message : "Alelo inválido",
			verificado: true,
		}
	}

	const totalDelLocus = await db.RV_ALELO_REFERENCIA.count({
		where: { locus: alelo.locus, activo: true },
	})
	if (totalDelLocus === 0) {
		return {
			valido: true,
			verificado: false,
			motivo: `Sin catálogo de referencia para el locus ${alelo.locus}; no se pudo verificar`,
		}
	}

	// La referencia se guarda a dos campos: un alelo de 4 campos es válido si su
	// prefijo de 2 existe en el catálogo.
	const existe = await db.RV_ALELO_REFERENCIA.count({
		where: {
			locus: alelo.locus,
			grupo: alelo.grupo,
			...(alelo.proteina ? { proteina: alelo.proteina } : {}),
			activo: true,
		},
	})

	return existe > 0
		? { valido: true, verificado: true }
		: {
				valido: false,
				verificado: true,
				motivo: `El alelo ${alelo.canonico} no existe en el catálogo IMGT/HLA cargado`,
			}
}
