import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { describe, it } from "node:test"

import { documentoABloques, generarPdfConsentimiento } from "./consentimiento-pdf.service"

const texto = (bloque: ReturnType<typeof documentoABloques>[number]) =>
	"tramos" in bloque ? bloque.tramos.map((t) => t.texto).join("") : ""

describe("documentoABloques", () => {
	it("interpreta el Markdown de la semilla, con negritas que cruzan renglones", () => {
		const bloques = documentoABloques(
			"# Título\n\nUn párrafo\nen dos renglones.\n\n- Uno **muy\n  importante** aquí\n1. Primero\n\n> Aviso\n> provisional\n\n---\n",
		)
		assert.deepEqual(
			bloques.map((b) => b.tipo),
			["h1", "p", "li", "li", "cita", "hr"],
		)
		assert.equal(texto(bloques[1]), "Un párrafo en dos renglones.")
		const li = bloques[2]
		assert.ok(li.tipo === "li")
		assert.deepEqual(
			li.tramos.filter((t) => t.negrita).map((t) => t.texto),
			["muy importante"],
		)
		assert.ok(bloques[3].tipo === "li" && bloques[3].marcador === "1.")
		assert.equal(texto(bloques[4]), "Aviso provisional")
	})

	it("interpreta el HTML sanitizado del panel", () => {
		const bloques = documentoABloques(
			'<h2>1. Objeto</h2><p>Acepto <strong>ser parte</strong> &amp; más.</p><ol><li><p>Uno</p></li><li>Dos</li></ol><blockquote><p>Nota</p></blockquote><p>Ver <a href="https://x.mx/aviso">aviso</a>.</p>',
		)
		assert.deepEqual(
			bloques.map((b) => b.tipo),
			["h2", "p", "li", "li", "cita", "p"],
		)
		assert.equal(texto(bloques[1]), "Acepto ser parte & más.")
		assert.ok(bloques[3].tipo === "li" && bloques[3].marcador === "2.")
		assert.equal(texto(bloques[5]), "Ver aviso (https://x.mx/aviso).")
	})
})

describe("generarPdfConsentimiento", () => {
	it("genera un PDF de varias páginas con el texto de la semilla, sin firma", async () => {
		const contenido = fs.readFileSync(path.resolve(__dirname, "../documentos/v1.md"), "utf8")
		const bytes = await generarPdfConsentimiento({
			donador: {
				nombre: "Ana",
				apellidoPat: "Núñez",
				curp: "NUPA900101MJCXXX09",
				email: "ana@example.org",
				codigoRegistro: "RV-1",
			},
			documento: { version: "v1", contenido, hash: "a".repeat(64) },
			consentimiento: { id: "1", fechaAceptacion: new Date(), ip: null, userAgent: "x".repeat(400) },
			firmaPng: null,
		})
		assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-")
		assert.ok(bytes.length > 3000)
	})
})
