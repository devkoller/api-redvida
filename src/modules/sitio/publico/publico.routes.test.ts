import { test } from "node:test"
import assert from "node:assert/strict"
import { publicoRouter } from "./publico.routes"

/** El sitio público no puede tener ni una ruta que escriba (mismo candado que api-sia). */
test("las rutas públicas son solo GET/HEAD", () => {
	const metodos = new Set<string>()
	for (const capa of (publicoRouter as unknown as { stack: Array<{ route?: { methods: Record<string, boolean> } }> }).stack) {
		if (capa.route) for (const m of Object.keys(capa.route.methods)) metodos.add(m.toUpperCase())
	}
	assert.ok(metodos.size > 0)
	for (const m of metodos) assert.ok(m === "GET" || m === "HEAD", `método no permitido: ${m}`)
})

test("detecta columnas faltantes también cuando SQL Server agrupa los errores", async () => {
	const { faltaColumna } = await import("./foto")
	const agrupado = { original: { message: "", errors: [{ message: "Invalid column name 'firma'." }, { message: "Invalid column name 'fecha_nota'." }] } }
	assert.equal(faltaColumna(agrupado), true)
	assert.equal(faltaColumna({ original: { message: "Invalid column name 'plantilla'." } }), true)
	assert.equal(faltaColumna(new Error("Login failed")), false)
})

test("vistas: la misma persona no suma dos veces la misma página en 30 minutos", async () => {
	const { _yaContada, _reiniciarVistas } = await import("./vistas.routes")
	_reiniciarVistas()
	assert.equal(_yaContada("1.2.3.4|7", 0), false)
	assert.equal(_yaContada("1.2.3.4|7", 60_000), true)
	assert.equal(_yaContada("1.2.3.4|8", 60_000), false, "otra página sí cuenta")
	assert.equal(_yaContada("1.2.3.4|7", 31 * 60_000), false, "pasada la ventana vuelve a contar")
})
