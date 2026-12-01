import { test } from "node:test"
import assert from "node:assert/strict"
import { convertirBloquesCms, enlaceDesdeUrl, htmlADocumento, htmlATexto, iconoNuevo } from "./convertir-cms"
import { FAQ_INICIO } from "@/scripts/datos/faq-inicio"
import { BLOQUES_PROPUESTA_1 } from "@/scripts/datos/propuesta-1"

test("HTML saneado → tiptap: párrafos, negritas, listas, enlaces y subtítulos", () => {
	const doc = htmlADocumento(
		'<p>Hola <strong>mundo</strong> <a href="/registro">regístrate</a> <a href="javascript:alert(1)">x</a></p><h3>Sub</h3><ul><li>uno</li><li><em>dos</em></li></ul>',
	) as unknown as { content: Array<{ type: string; content?: unknown[] }> }
	assert.deepEqual(
		doc.content.map((n) => n.type),
		["paragraph", "heading", "bulletList"],
	)
	const texto = JSON.stringify(doc)
	assert.ok(texto.includes('"href":"/registro"'))
	assert.ok(!texto.includes("javascript"), "un enlace no permitido pierde el enlace, no el texto")
	assert.equal(htmlATexto("<p>Uno</p><p>dos <b>tres</b></p>"), "Uno dos tres")
})

test("enlaces e íconos", () => {
	assert.deepEqual(enlaceDesdeUrl("/registro"), { tipo: "ruta", ruta: "/registro" })
	assert.deepEqual(enlaceDesdeUrl("https://coecytjal.gob.mx"), { tipo: "externo", url: "https://coecytjal.gob.mx" })
	assert.equal(enlaceDesdeUrl("//malo.com"), null)
	assert.equal(iconoNuevo("Heart"), "corazon")
	assert.equal(iconoNuevo("ShieldCheck"), "verificado")
	assert.equal(iconoNuevo("Dna"), "adn")
})

test("las preguntas frecuentes pasan a un acordeón", async () => {
	const { bloques, avisos } = await convertirBloquesCms([{ tipo: "faq", contenido: FAQ_INICIO }])
	assert.equal(avisos.length, 0)
	assert.equal(bloques[0]?.tipo, "acordeon")
	assert.ok(bloques[0]?.tipo === "acordeon" && bloques[0].elementos.length === 4)
})

test("la landing narrativa completa convierte y valida (todos los tipos de su guion)", async () => {
	const { bloques } = await convertirBloquesCms(BLOQUES_PROPUESTA_1 as never)
	assert.ok(bloques.length >= BLOQUES_PROPUESTA_1.length)
	const tipos = new Set(bloques.map((b) => b.tipo))
	for (const t of ["hero", "titulo", "texto", "cifras", "cronologia", "seccion", "destacado"]) assert.ok(tipos.has(t as never), `falta ${t}`)
})

test("portada de respaldo con imagen: usa el resolvedor y arma el botón al registro", async () => {
	const { bloques } = await convertirBloquesCms(
		[
			{ tipo: "hero", contenido: { titulo: "Sé la coincidencia", subtitulo: "<p>Un hisopo</p>", cta_texto: "Registrarme", cta_url: "/registro", imagen_url: "/fotos/x.jpg", nota: "Gratuito" } },
			{ tipo: "cta", contenido: { titulo: "Tres minutos", texto: "<p>Solo tu CURP</p>", cta_texto: "Registrarme", cta_url: "/registro" } },
		],
		{ imagen: async () => 7 },
	)
	const hero = bloques[0]
	assert.ok(hero?.tipo === "hero")
	assert.equal(hero.imagen?.archivoId, 7)
	assert.equal(hero.subtitulo, "Un hisopo. Gratuito")
	assert.deepEqual(hero.acciones[0]?.enlace, { tipo: "ruta", ruta: "/registro" })
	assert.equal(bloques[1]?.tipo, "destacado")
})
