/**
 * Batería de validación de CURP y edad (criterio de aceptación de RV-2.2).
 *
 *   pnpm test:curp
 *
 * No necesita base de datos: `donadores.format.ts` es lógica pura. Sale con
 * código 1 si algo falla, así que sirve tal cual en CI.
 *
 * Las CURP de prueba son sintéticas —estructura y dígito verificador válidos,
 * sin corresponder a ninguna persona real—.
 */
import {
	calcularEdad,
	edadEnRango,
	isValidCurp,
	validateCurpAgainstPersonData,
} from "@/modules/donadores/donadores.format"

let fallos = 0
const check = (etiqueta: string, real: unknown, esperado: unknown) => {
	const ok = JSON.stringify(real) === JSON.stringify(esperado)
	if (!ok) fallos++
	console.log(`${ok ? "✓" : "✗"} ${etiqueta}${ok ? "" : `  → obtuve ${JSON.stringify(real)}, esperaba ${JSON.stringify(esperado)}`}`)
}

console.log("--- estructura y dígito verificador ---")
// CURPs con dígito verificador correcto
check("MELM830514HJCNPR04 válida", isValidCurp("MELM830514HJCNPR04"), true)
check("GOAL920315MDFNLR02 válida", isValidCurp("GOAL920315MDFNLR02"), true)
check("minúsculas se normalizan", isValidCurp("melm830514hjcnpr04"), true)
check("con espacios se normaliza", isValidCurp("  MELM830514HJCNPR04 "), true)

console.log("\n--- rechazos ---")
check("dígito verificador alterado", isValidCurp("MELM830514HJCNPR05"), false)
check("muy corta", isValidCurp("MELM830514HJC"), false)
check("entidad inexistente (ZZ)", isValidCurp("MELM830514HZZNPR07"), false)
check("mes 13", isValidCurp("MELM831314HJCNPR07"), false)
check("día 32", isValidCurp("MELM830532HJCNPR07"), false)
check("sexo inválido (K)", isValidCurp("MELM830514KJCNPR07"), false)
check("vocal en consonantes internas", isValidCurp("MELM830514HJCAPR07"), false)
check("vacía", isValidCurp(""), false)
check("null", isValidCurp(null), false)

console.log("\n--- coherencia contra los datos de la persona ---")
const persona = {
	nombre: "MARIO",
	apellidoPat: "MENDOZA",
	apellidoMat: "LOPEZ",
	fechaNacimiento: "1983-05-14",
	sexoClave: "MASCULINO",
}
const r1 = validateCurpAgainstPersonData("MELM830514HJCNPR04", persona)
check("coincide todo", [r1.valid, r1.nombreCoincide, r1.fechaCoincide, r1.sexoCoincide], [true, true, true, true])

const r2 = validateCurpAgainstPersonData("MELM830514HJCNPR04", { ...persona, fechaNacimiento: "1990-01-01" })
check("fecha distinta → solo falla fecha", [r2.valid, r2.nombreCoincide, r2.fechaCoincide], [false, true, false])

const r3 = validateCurpAgainstPersonData("MELM830514HJCNPR04", { ...persona, sexoClave: "FEMENINO" })
check("sexo distinto → solo falla sexo", [r3.valid, r3.nombreCoincide, r3.fechaCoincide, r3.sexoCoincide], [false, true, true, false])

const r4 = validateCurpAgainstPersonData("MELM830514HJCNPR04", { ...persona, apellidoPat: "RAMIREZ" })
check("apellido distinto → falla nombre", [r4.valid, r4.nombreCoincide], [false, false])

const r5 = validateCurpAgainstPersonData("MELM830514HJCNPR04", { ...persona, sexoClave: null })
check("sin clave de sexo → no se valida sexo", [r5.valid, r5.sexoCoincide], [true, true])

const r6 = validateCurpAgainstPersonData("MELM830514HJCNPR05", persona)
check("estructura inválida corta la evaluación", [r6.valid, r6.estructuraValida], [false, false])

console.log("\n--- acentos, Ñ y partículas ---")
const conAcentos = validateCurpAgainstPersonData("MELM830514HJCNPR04", {
	...persona,
	apellidoPat: "Méndoza",
	apellidoMat: "López",
	nombre: "Mario",
})
check("acentos y minúsculas se normalizan", conAcentos.valid, true)

const conParticula = validateCurpAgainstPersonData("MELM830514HJCNPR04", {
	...persona,
	apellidoPat: "DE MENDOZA",
})
check("partícula 'DE' se ignora", conParticula.nombreCoincide, true)

const compuesto = validateCurpAgainstPersonData("MELM830514HJCNPR04", {
	...persona,
	nombre: "JOSE MARIO",
})
check("'JOSE' cede al segundo nombre", compuesto.nombreCoincide, true)

console.log("\n--- edad ---")
const hoy = new Date("2026-08-01T12:00:00Z")
check("cumple 18 hoy → 18", calcularEdad("2008-08-01", hoy), 18)
check("cumple 18 mañana → 17", calcularEdad("2008-08-02", hoy), 17)
check("18 en rango", edadEnRango("2008-08-01", hoy), true)
check("17 fuera de rango", edadEnRango("2008-08-02", hoy), false)
check("55 en rango", edadEnRango("1971-08-01", hoy), true)
check("56 fuera de rango", edadEnRango("1970-07-31", hoy), false)
check("fecha basura → null", calcularEdad("no-es-fecha", hoy), null)
check("formato dd/mm/aaaa rechazado", calcularEdad("14/05/1983", hoy), null)

console.log(`\n${fallos === 0 ? "todas las pruebas pasan" : `${fallos} fallos`}`)
process.exit(fallos === 0 ? 0 : 1)
