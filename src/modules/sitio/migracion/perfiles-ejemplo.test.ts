import { test } from "node:test"
import assert from "node:assert/strict"
import { avatarEjemplo, bloquesPerfil } from "./perfiles-ejemplo"
import { detectarTipo, dimensiones } from "../archivos/storage.service"

test("perfil de ejemplo válido y avatar PNG de 600×600", async () => {
	const bloques = bloquesPerfil({ nombre: "Persona 1", cargo: "Responsable técnico", fotoId: 5, volverPaginaId: 4 })
	assert.deepEqual(bloques.map((b) => b.tipo), ["seccion", "texto", "boton"])
	const png = await avatarEjemplo(1)
	const tipo = await detectarTipo(png, "persona-1.png")
	assert.equal(tipo.extension, "png")
	assert.deepEqual(await dimensiones(png, tipo), { ancho: 600, alto: 600 })
})
