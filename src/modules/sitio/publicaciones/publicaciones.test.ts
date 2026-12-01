import { test } from "node:test"
import assert from "node:assert/strict"
import { normalizarDoi, publicacionSchema } from "./publicaciones.service"
import { conPublicaciones, construirFoto, publicacionesDe } from "../publico/construir"
import { archivos, paginas, redirecciones, sitio } from "../publico/fixtures.test-util"

test("DOI: acepta las formas comunes y rechaza lo que no es", () => {
	assert.equal(normalizarDoi("https://doi.org/10.1016/j.bbmt.2025.01.002"), "10.1016/j.bbmt.2025.01.002")
	assert.equal(normalizarDoi("doi: 10.1182/blood-2024-1"), "10.1182/blood-2024-1")
	assert.equal(normalizarDoi("no-es-doi"), null)
	assert.ok(!publicacionSchema.safeParse({ titulo: "Algo", url: "javascript:alert(1)" }).success)
	assert.ok(publicacionSchema.safeParse({ titulo: "Algo", url: "https://example.org/x", doi: "https://doi.org/10.1182/abc" }).success)
})

test("publicaciones en la foto: todas, por perfil y conteo para las tarjetas", () => {
	const foto = conPublicaciones(
		construirFoto(sitio, paginas, archivos, redirecciones, 0),
		[
			{ articulo_id: 1, titulo: "Vieja", autores: null, medio: null, anio: 2020, tipo: "articulo", url: "https://e.org/1", doi: null, resumen: null },
			{ articulo_id: 2, titulo: "Nueva", autores: null, medio: null, anio: 2025, tipo: "articulo", url: "https://e.org/2", doi: null, resumen: null },
		],
		[
			{ articulo_id: 1, pagina_id: paginas[1]!.pagina_id, orden: 0 },
			{ articulo_id: 2, pagina_id: paginas[1]!.pagina_id, orden: 0 },
			{ articulo_id: 2, pagina_id: 99999, orden: 1 },
		],
	)
	assert.deepEqual(foto.articulos.map((a) => a.titulo), ["Nueva", "Vieja"])
	assert.equal(foto.articulos[0]?.miembros.length, 1, "un perfil que no está publicado no se enlaza")
	const pid = paginas[1]!.pagina_id
	const r = publicacionesDe(foto, [
		{ id: "b1", tipo: "publicaciones", autor: { paginaId: pid }, cantidad: 50, agrupar: "anio", mostrarResumen: false },
		{ id: "b2", tipo: "personas", presentacion: "ventana", elementos: [{ id: "p", nombre: "X", enlace: { tipo: "pagina", paginaId: pid } }] },
	] as never)
	assert.equal(r.publicaciones[`autor-${pid}`]?.length, 2)
	assert.equal(r.conteo[pid], 2)
})
