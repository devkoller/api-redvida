import { test } from "node:test"
import assert from "node:assert/strict"
import { bloquesNoticia, bloquesPaginaNoticias, ilustracionEjemplo, NOTICIAS_EJEMPLO, pdfEjemplo } from "./noticias-ejemplo"
import { detectarTipo } from "../archivos/storage.service"

test("noticias de ejemplo: bloques válidos, imagen PNG y PDF completo", async () => {
	const b = bloquesNoticia(NOTICIAS_EJEMPLO[0]!, { enTexto: 1, galeria: [2, 3, 4], pdf: 5 })
	assert.deepEqual(b.map((x) => x.tipo), ["texto", "galeria", "documentos"])
	assert.equal(bloquesPaginaNoticias(9)[1]?.tipo, "noticias")
	assert.equal((await detectarTipo(await ilustracionEjemplo("Hola", "#7B0D1E"), "a.png")).extension, "png")
	assert.equal((await detectarTipo(await pdfEjemplo("Boletín"), "b.pdf")).extension, "pdf")
})
