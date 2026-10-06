/**
 * Batería del parser de nomenclatura HLA (criterio de aceptación de RV-5.1).
 *
 *   pnpm test:hla
 *
 * No necesita base de datos: `hla-parser.service.ts` es lógica pura salvo
 * `validateAgainstReference`, que no se ejercita aquí. Sale con código 1 si algo
 * falla, así que sirve tal cual en CI.
 */
import {
	HlaParseError,
	interpretacionPrincipal,
	parseAllele,
	parseGlString,
	tryParseAllele,
	type Locus,
} from "@/modules/hla/services/hla-parser.service"

let fallos = 0
let total = 0

const check = (etiqueta: string, real: unknown, esperado: unknown) => {
	total++
	const ok = JSON.stringify(real) === JSON.stringify(esperado)
	if (!ok) fallos++
	console.log(
		`${ok ? "✓" : "✗"} ${etiqueta}${ok ? "" : `\n    obtuve   ${JSON.stringify(real)}\n    esperaba ${JSON.stringify(esperado)}`}`,
	)
}

/** Comprueba que una entrada sea rechazada. */
const rechaza = (etiqueta: string, entrada: string) => {
	total++
	let lanzo = false
	try {
		parseAllele(entrada)
	} catch (error) {
		lanzo = error instanceof HlaParseError
	}
	if (!lanzo) fallos++
	console.log(`${lanzo ? "✓" : "✗"} ${etiqueta}${lanzo ? "" : "  → no fue rechazado"}`)
}

/** Resumen compacto de un alelo, para comparar sin ruido. */
const resumen = (entrada: string) => {
	const a = parseAllele(entrada)
	return [a.locus, a.grupo, a.proteina, a.campo3, a.campo4, a.sufijo, a.resolucion, a.canonico]
}

console.log("──── Formas de entrada equivalentes ────")
const CANONICO_A0201 = ["A", "02", "01", null, null, null, "alta", "A*02:01"]
check("HLA-A*02:01", resumen("HLA-A*02:01"), CANONICO_A0201)
check("A*02:01 (sin prefijo)", resumen("A*02:01"), CANONICO_A0201)
check("A02:01 (sin asterisco)", resumen("A02:01"), CANONICO_A0201)
check("a*02:01 (minúsculas)", resumen("a*02:01"), CANONICO_A0201)
check("  A*02:01   (con espacios)", resumen("  A*02:01   "), CANONICO_A0201)
check("HLA - A * 02:01 (espacios internos)", resumen("HLA - A * 02:01"), CANONICO_A0201)

console.log("\n──── Resoluciones ────")
check("A*02 → baja", resumen("A*02"), ["A", "02", null, null, null, null, "baja", "A*02"])
check("A*02:01 → alta", parseAllele("A*02:01").resolucion, "alta")
check("A*02:01:01 → alélica", parseAllele("A*02:01:01").resolucion, "alelica")
check("A*02:01:01:01 → alélica", parseAllele("A*02:01:01:01").resolucion, "alelica")
check(
	"4 campos completos",
	resumen("A*02:01:01:02"),
	["A", "02", "01", "01", "02", null, "alelica", "A*02:01:01:02"],
)

console.log("\n──── Sufijos de expresión ────")
check(
	"A*24:02:01:02L (baja expresión)",
	resumen("A*24:02:01:02L"),
	["A", "24", "02", "01", "02", "L", "alelica", "A*24:02:01:02L"],
)
check("A*01:01:01:02N (nulo)", parseAllele("A*01:01:01:02N").sufijo, "N")
check("B*44:02:01:02S (soluble)", parseAllele("B*44:02:01:02S").sufijo, "S")
check("C*01:02Q (cuestionable)", parseAllele("C*01:02Q").sufijo, "Q")
check("sufijo en baja resolución", parseAllele("A*02N").sufijo, "N")
check("sin sufijo → null", parseAllele("A*02:01").sufijo, null)

console.log("\n──── Loci ────")
for (const locus of ["A", "B", "C", "DRB1", "DQB1", "DPB1", "DRB3", "DRB4", "DRB5", "DQA1", "DPA1"]) {
	check(`locus ${locus}`, parseAllele(`${locus}*01:01`).locus, locus)
}

console.log("\n──── Equivalencias serológicas antiguas ────")
check("Cw*06:02 → C", parseAllele("Cw*06:02").locus, "C")
check("DR*04:01 → DRB1", parseAllele("DR*04:01").locus, "DRB1")
check("DQ*03:01 → DQB1", parseAllele("DQ*03:01").locus, "DQB1")
check("DP*04:01 → DPB1", parseAllele("DP*04:01").locus, "DPB1")

console.log("\n──── Grupos de tres dígitos ────")
check("B*100:01", resumen("B*100:01"), ["B", "100", "01", null, null, null, "alta", "B*100:01"])
check("DRB1*13:100", parseAllele("DRB1*13:100").proteina, "100")

console.log("\n──── Entradas inválidas ────")
rechaza("cadena vacía", "")
rechaza("solo espacios", "   ")
rechaza("locus inexistente", "Z*02:01")
rechaza("locus no permitido (MICA)", "MICA*001")
rechaza("campo con letras", "A*XX:01")
rechaza("un solo dígito en el grupo", "A*2:01")
rechaza("cuatro dígitos en el grupo", "A*0201:01")
rechaza("sufijo inválido", "A*02:01X")
rechaza("dos puntos seguidos", "A*02::01")
rechaza("termina en dos puntos", "A*02:")
rechaza("texto arbitrario", "no es un alelo")
rechaza("solo el locus", "A*")
rechaza("cinco campos", "A*02:01:01:01:01")

console.log("\n──── tryParseAllele no lanza ────")
check("entrada válida", tryParseAllele("A*02:01")?.canonico, "A*02:01")
check("entrada inválida → null", tryParseAllele("basura"), null)

console.log("\n──── GL String ────")
const glSimple = parseGlString("A*01:01+A*02:01")
check("dos copias, un locus", glSimple.loci.length, 1)
check("copias del genotipo", glSimple.loci[0]!.genotipos[0]!.copias.length, 2)
check(
	"alelos de cada copia",
	glSimple.loci[0]!.genotipos[0]!.copias.map((c) => c.alelos[0]!.canonico),
	["A*01:01", "A*02:01"],
)

const glAmbiguo = parseGlString("A*01:01/A*01:02+A*02:01")
check(
	"ambigüedad en la primera copia",
	glAmbiguo.loci[0]!.genotipos[0]!.copias[0]!.alelos.map((a) => a.canonico),
	["A*01:01", "A*01:02"],
)
check(
	"segunda copia sin ambigüedad",
	glAmbiguo.loci[0]!.genotipos[0]!.copias[1]!.alelos.length,
	1,
)

const glMultilocus = parseGlString("A*01:01+A*02:01^B*07:02+B*08:01^DRB1*15:01+DRB1*03:01")
check("tres loci separados por ^", glMultilocus.loci.map((l) => l.locus), ["A", "B", "DRB1"])

const glGenotipos = parseGlString("A*01:01+A*02:01|A*01:02+A*02:02")
check("dos genotipos alternativos", glGenotipos.loci[0]!.genotipos.length, 2)

const glHomocigoto = parseGlString("A*02:01+A*02:01")
check(
	"homocigoto explícito",
	glHomocigoto.loci[0]!.genotipos[0]!.copias.map((c) => c.alelos[0]!.canonico),
	["A*02:01", "A*02:01"],
)

console.log("\n──── GL String inválida ────")
const rechazaGl = (etiqueta: string, entrada: string) => {
	total++
	let lanzo = false
	try {
		parseGlString(entrada)
	} catch (error) {
		lanzo = error instanceof HlaParseError
	}
	if (!lanzo) fallos++
	console.log(`${lanzo ? "✓" : "✗"} ${etiqueta}${lanzo ? "" : "  → no fue rechazada"}`)
}
rechazaGl("vacía", "")
rechazaGl("mezcla loci sin ^", "A*01:01+B*07:02")
rechazaGl("alelo inválido dentro", "A*01:01+A*ZZ")

console.log("\n──── Interpretación principal ────")
const principal = interpretacionPrincipal(
	parseGlString("A*01:01/A*01:02+A*02:01"),
	"A" as Locus,
)
check("toma el primer alelo de cada copia", [principal?.alelo1.canonico, principal?.alelo2.canonico], [
	"A*01:01",
	"A*02:01",
])
check("marca que hubo ambigüedad", principal?.ambiguo, true)

const sinAmbiguedad = interpretacionPrincipal(parseGlString("A*01:01+A*02:01"), "A" as Locus)
check("sin ambigüedad", sinAmbiguedad?.ambiguo, false)

const unaCopia = interpretacionPrincipal(parseGlString("A*02:01"), "A" as Locus)
check(
	"una sola copia se interpreta homocigota",
	[unaCopia?.alelo1.canonico, unaCopia?.alelo2.canonico],
	["A*02:01", "A*02:01"],
)

const otroLocus = interpretacionPrincipal(parseGlString("A*01:01+A*02:01"), "B" as Locus)
check("locus ausente → null", otroLocus, null)

console.log(
	`\n${total} casos · ${fallos === 0 ? "todos pasan" : `${fallos} fallos`}`,
)
process.exit(fallos === 0 ? 0 : 1)
