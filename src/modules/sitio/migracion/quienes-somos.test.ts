import { test } from "node:test"
import assert from "node:assert/strict"
import { bloquesQuienesSomos } from "./quienes-somos"

test("«Quiénes somos» nace válida, con el equipo en ventana", () => {
	const bloques = bloquesQuienesSomos()
	const personas = bloques.find((b) => b.tipo === "personas")
	assert.ok(personas?.tipo === "personas" && personas.presentacion === "ventana" && personas.elementos.length === 4)
	assert.equal(bloques[0]?.tipo, "hero")
})
