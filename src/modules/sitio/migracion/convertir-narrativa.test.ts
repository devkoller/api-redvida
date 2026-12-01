import { test } from "node:test"
import assert from "node:assert/strict"
import { PLANTILLAS_PAGINA, validarEstructuraPlantilla } from "@redvida/bloques"
import { convertirNarrativa } from "./convertir-narrativa"
import { BLOQUES_PROPUESTA_1 } from "@/scripts/datos/propuesta-1"

test("la landing narrativa pasa a 13 bloques, uno por escena, que respetan la plantilla", () => {
	const bloques = convertirNarrativa(BLOQUES_PROPUESTA_1, BLOQUES_PROPUESTA_1)
	assert.equal(bloques.length, PLANTILLAS_PAGINA.narrativa.escenas.length)
	assert.deepEqual(validarEstructuraPlantilla("narrativa", bloques), [])
	const hero = bloques[0]
	assert.ok(hero?.tipo === "hero" && hero.nota && hero.acciones.length === 1)
	const cta = bloques[12]
	assert.ok(cta?.tipo === "destacado" && cta.boton && cta.nota)
	const cierre = bloques[11]
	assert.ok(cierre?.tipo === "titulo" && cierre.texto.startsWith("Ahora mismo alguien"))
	const requisitos = JSON.stringify(bloques[8])
	assert.ok(requisitos.includes("bulletList"))
})

test("una escena que falta en el CMS anterior se toma de la semilla", () => {
	const sinCifras = BLOQUES_PROPUESTA_1.filter((b) => b.contenido.ancla !== "cifras")
	const bloques = convertirNarrativa(sinCifras, BLOQUES_PROPUESTA_1)
	assert.equal(bloques[4]?.tipo, "cifras")
})
