/**
 * Batería del algoritmo de compatibilidad (criterio de aceptación de RV-6.1).
 *
 *   pnpm test:matching
 *
 * Ejercita `matchLocus` y `sameAllele`, que son lógica pura, con los casos que
 * el plan exige verificar clínicamente: 10/10 exacto, 9/10 con el mismatch en
 * el locus correcto, homocigoto sin doble conteo y baja resolución marcada como
 * potencial.
 *
 * No toca la base de datos: la búsqueda completa se prueba end-to-end en
 * `docs/api/e2e-compatibilidad.sh`.
 */
import {
	matchLocus,
	sameAllele,
} from "@/modules/compatibilidad/services/matching.service"
import { parseAllele } from "@/modules/hla/services/hla-parser.service"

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

const par = (a: string, b: string) =>
	[parseAllele(a), parseAllele(b)] as [ReturnType<typeof parseAllele>, ReturnType<typeof parseAllele>]

console.log("──── sameAllele ────")
check("mismo alelo a 2 campos", sameAllele(parseAllele("A*02:01"), parseAllele("A*02:01")).igual, true)
check("distinta proteína", sameAllele(parseAllele("A*02:01"), parseAllele("A*02:02")).igual, false)
check("distinto grupo", sameAllele(parseAllele("A*02:01"), parseAllele("A*11:01")).igual, false)
check("distinto locus", sameAllele(parseAllele("A*02:01"), parseAllele("B*02:01")).igual, false)
check(
	"4 campos vs 2 campos coinciden (se compara a 2)",
	sameAllele(parseAllele("A*02:01:01:01"), parseAllele("A*02:01")).igual,
	true,
)
check(
	"nivel alélico cuando ambos traen campo 3",
	sameAllele(parseAllele("A*02:01:01"), parseAllele("A*02:01:01")).nivel,
	"alelica",
)
check(
	"nivel alto con solo 2 campos",
	sameAllele(parseAllele("A*02:01"), parseAllele("A*02:01")).nivel,
	"alta",
)

console.log("\n──── Baja resolución → potencial ────")
const bajaIgual = sameAllele(parseAllele("A*02:01"), parseAllele("A*02"))
check("A*02:01 vs A*02 coinciden por grupo", bajaIgual.igual, true)
check("...y se marcan como potencial", bajaIgual.nivel, "potencial")

const bajaDistinta = sameAllele(parseAllele("A*02:01"), parseAllele("A*11"))
check("A*02:01 vs A*11 no coinciden", bajaDistinta.igual, false)

console.log("\n──── Alelos nulos ────")
check(
	"A*01:01N no equivale a A*01:01 expresado",
	sameAllele(parseAllele("A*01:01N"), parseAllele("A*01:01")).igual,
	false,
)
check(
	"dos nulos idénticos sí coinciden",
	sameAllele(parseAllele("A*01:01N"), parseAllele("A*01:01N")).igual,
	true,
)

console.log("\n──── matchLocus · emparejamiento óptimo ────")
check(
	"coincidencia total 2/2",
	matchLocus(par("A*02:01", "A*11:01"), par("A*02:01", "A*11:01")).match,
	2,
)
check(
	"orden invertido también da 2/2 (no es posicional)",
	matchLocus(par("A*02:01", "A*11:01"), par("A*11:01", "A*02:01")).match,
	2,
)
check(
	"un alelo distinto → 1/2",
	matchLocus(par("A*02:01", "A*11:01"), par("A*02:01", "A*24:02")).match,
	1,
)
check(
	"ninguno coincide → 0/2",
	matchLocus(par("A*02:01", "A*11:01"), par("A*24:02", "A*68:01")).match,
	0,
)

console.log("\n──── Homocigotos: sin doble conteo ────")
check(
	"paciente homocigoto vs donador heterocigoto → 1",
	matchLocus(par("A*02:01", "A*02:01"), par("A*02:01", "A*11:01")).match,
	1,
)
check(
	"donador homocigoto vs paciente heterocigoto → 1",
	matchLocus(par("A*02:01", "A*11:01"), par("A*02:01", "A*02:01")).match,
	1,
)
check(
	"ambos homocigotos iguales → 2",
	matchLocus(par("A*02:01", "A*02:01"), par("A*02:01", "A*02:01")).match,
	2,
)
check(
	"ambos homocigotos distintos → 0",
	matchLocus(par("A*02:01", "A*02:01"), par("A*11:01", "A*11:01")).match,
	0,
)

console.log("\n──── Identificación del mismatch ────")
const conMismatch = matchLocus(par("C*07:01", "C*07:02"), par("C*07:01", "C*03:04"))
check("puntaje 1/2", conMismatch.match, 1)
check("mismatch identificado", conMismatch.mismatch, {
	paciente: "C*07:02",
	donador: "C*03:04",
})

const sinMismatch = matchLocus(par("A*02:01", "A*11:01"), par("A*02:01", "A*11:01"))
check("sin mismatch cuando es 2/2", sinMismatch.mismatch, undefined)

console.log("\n──── Nivel del locus ────")
check(
	"un locus con baja resolución degrada a potencial",
	matchLocus(par("A*02:01", "A*11:01"), par("A*02", "A*11:01")).nivel,
	"potencial",
)
check(
	"todo en alta resolución se mantiene alto",
	matchLocus(par("A*02:01", "A*11:01"), par("A*02:01", "A*11:01")).nivel,
	"alta",
)

console.log("\n──── Escenario clínico: 10/10 vs 9/10 ────")
const loci: [string, [string, string], [string, string]][] = [
	["A", ["A*02:01", "A*11:01"], ["A*02:01", "A*11:01"]],
	["B", ["B*07:02", "B*08:01"], ["B*07:02", "B*08:01"]],
	["C", ["C*07:01", "C*07:02"], ["C*07:01", "C*03:04"]],
	["DRB1", ["DRB1*15:01", "DRB1*03:01"], ["DRB1*15:01", "DRB1*03:01"]],
	["DQB1", ["DQB1*06:02", "DQB1*02:01"], ["DQB1*06:02", "DQB1*02:01"]],
]

let puntaje = 0
let locusDelMismatch = ""
for (const [locus, paciente, donador] of loci) {
	const resultado = matchLocus(par(paciente[0], paciente[1]), par(donador[0], donador[1]))
	puntaje += resultado.match
	if (resultado.match < 2) locusDelMismatch = locus
}
check("puntaje total 9/10", puntaje, 9)
check("el mismatch está en C", locusDelMismatch, "C")

console.log(`\n${total} casos · ${fallos === 0 ? "todos pasan" : `${fallos} fallos`}`)
process.exit(fallos === 0 ? 0 : 1)
