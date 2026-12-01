import { nuevoId, PLANTILLAS_PAGINA, validarBloques, type Bloque, type BloqueEntrada, type DocumentoRico } from "@redvida/bloques"

import { enlaceDesdeUrl, htmlADocumento, htmlATexto, opc, txt, type BloqueCmsAnterior } from "./convertir-cms"

/**
 * La landing narrativa del CMS anterior (página `propuesta-1`, 13 bloques con `ancla`) →
 * los 13 bloques de una página del constructor con plantilla `narrativa`, UNO POR ESCENA y en
 * el orden de `PLANTILLAS_PAGINA.narrativa`. Puro: no toca base ni disco.
 *
 * A diferencia de `convertirBloquesCms` (que puede partir un bloque en varios), aquí cada
 * escena es exactamente un bloque, porque el webapp los vuelve a leer por posición para
 * pintarlos sobre la escena 3D (`features/narrativa/data/desdeConstructor.ts`):
 *   hero            → hero (con `nota`)
 *   manifiesto      → titulo (texto = frase, subtítulo = pie)
 *   texto_apartados → texto: h2 = título, párrafos = entrada, cada h3 + párrafos = un apartado
 *   estadisticas    → cifras (subtítulo = descripción)
 *   timeline        → cronologia (subtítulo = descripción; fecha = «Paso n», no se muestra)
 *   lista           → texto: h2 = título, párrafos = descripción, viñetas = puntos, párrafo final = nota
 *   tarjetas        → acordeon (cada tarjeta, una pregunta)
 *   cierre          → titulo (texto = título, subtítulo = texto)
 *   cta             → destacado de marca (con `nota`)
 * Los íconos y rótulos de capítulo no se editan: son parte del guion (la estructura).
 */

type NodoDoc = Record<string, unknown>
const contenidoDe = (doc: DocumentoRico) => (doc as unknown as { content: NodoDoc[] }).content.filter((n) => n.content)
const encabezado = (nivel: 2 | 3, texto: string): NodoDoc => ({ type: "heading", attrs: { level: nivel }, content: [{ type: "text", text: texto }] })
const doc = (content: NodoDoc[]) => ({ type: "doc", content }) as unknown as DocumentoRico

function convertirEscena(tipoDestino: string, c: Record<string, unknown>): BloqueEntrada | null {
	const id = nuevoId()
	switch (tipoDestino) {
		case "hero": {
			const enlace = enlaceDesdeUrl(c.cta_url) ?? { tipo: "ruta", ruta: "/registro" }
			return {
				id,
				tipo: "hero",
				antetitulo: opc(c.antetitulo, 120),
				titulo: txt(c.titulo, 200),
				subtitulo: opc(htmlATexto(c.subtitulo), 400),
				nota: opc(c.nota, 200),
				acciones: txt(c.cta_texto) ? [{ id: nuevoId(), texto: txt(c.cta_texto, 60), enlace }] : [],
			} as unknown as BloqueEntrada
		}
		case "titulo":
			// manifiesto (texto/pie) o cierre (titulo/texto)
			return {
				id,
				tipo: "titulo",
				// cierre trae título y texto; manifiesto, texto y pie.
				texto: txt(c.titulo ? c.titulo : c.texto, 200),
				subtitulo: opc(htmlATexto(c.titulo ? c.texto : c.pie), 400),
				alineacion: "centro",
			} as unknown as BloqueEntrada
		case "texto": {
			const partes: NodoDoc[] = []
			if (txt(c.titulo)) partes.push(encabezado(2, txt(c.titulo, 200)))
			if (Array.isArray(c.puntos)) {
				// lista: descripción, viñetas y nota
				partes.push(...contenidoDe(htmlADocumento(c.descripcion as string)))
				const items = (c.puntos as unknown[])
					.map((p) => (typeof p === "string" ? p : String((p as Record<string, unknown>)?.texto ?? "")))
					.map((p) => contenidoDe(htmlADocumento(p)))
					.filter((x) => x.length)
					.map((content) => ({ type: "listItem", content }))
				if (items.length) partes.push({ type: "bulletList", content: items })
				if (txt(c.nota)) partes.push({ type: "paragraph", content: [{ type: "text", text: txt(c.nota, 300) }] })
			} else {
				partes.push(...contenidoDe(htmlADocumento(c.entrada as string)))
				for (const a of Array.isArray(c.apartados) ? (c.apartados as Record<string, unknown>[]) : []) {
					if (txt(a.subtitulo)) partes.push(encabezado(3, txt(a.subtitulo, 160)))
					partes.push(...contenidoDe(htmlADocumento(a.texto as string)))
				}
			}
			return { id, tipo: "texto", contenido: doc(partes) } as unknown as BloqueEntrada
		}
		case "cifras":
			return {
				id,
				tipo: "cifras",
				titulo: opc(c.titulo, 200),
				subtitulo: opc(htmlATexto(c.descripcion), 400),
				elementos: (Array.isArray(c.cifras) ? (c.cifras as Record<string, unknown>[]) : []).map((x) => ({
					id: nuevoId(),
					valor: txt(x.valor, 20),
					etiqueta: txt(x.etiqueta, 120),
				})),
			} as unknown as BloqueEntrada
		case "cronologia":
			return {
				id,
				tipo: "cronologia",
				titulo: opc(c.titulo, 200),
				subtitulo: opc(htmlATexto(c.descripcion), 400),
				elementos: (Array.isArray(c.pasos) ? (c.pasos as Record<string, unknown>[]) : []).map((p, i) => ({
					id: nuevoId(),
					fecha: `Paso ${i + 1}`,
					titulo: txt(p.titulo, 150),
					texto: opc(htmlATexto(p.texto), 600),
				})),
			} as unknown as BloqueEntrada
		case "acordeon":
			return {
				id,
				tipo: "acordeon",
				titulo: opc(c.titulo, 200),
				elementos: (Array.isArray(c.tarjetas) ? (c.tarjetas as Record<string, unknown>[]) : []).map((t) => ({
					id: nuevoId(),
					titulo: txt(t.titulo, 200),
					contenido: htmlADocumento(t.texto as string),
				})),
			} as unknown as BloqueEntrada
		case "destacado": {
			const enlace = enlaceDesdeUrl(c.cta_url) ?? { tipo: "ruta", ruta: "/registro" }
			return {
				id,
				tipo: "destacado",
				variante: "marca",
				icono: "corazon",
				titulo: txt(c.titulo, 200),
				texto: opc(htmlATexto(c.texto), 600),
				nota: opc(c.nota, 200),
				...(txt(c.cta_texto) ? { boton: { texto: txt(c.cta_texto, 60), enlace } } : {}),
			} as unknown as BloqueEntrada
		}
		default:
			return null
	}
}

/**
 * Convierte por `ancla` = clave de la escena. Una escena sin bloque en el CMS anterior se toma
 * de `respaldo` (la semilla del guion), para que la página nazca completa.
 */
export function convertirNarrativa(anteriores: BloqueCmsAnterior[], respaldo: BloqueCmsAnterior[]): Bloque[] {
	const porAncla = (lista: BloqueCmsAnterior[]) => new Map(lista.map((b) => [String(b.contenido?.ancla ?? ""), b]))
	const viejos = porAncla(anteriores)
	const semilla = porAncla(respaldo)
	const salida = PLANTILLAS_PAGINA.narrativa.escenas.map((escena) => {
		const origen = viejos.get(escena.clave) ?? semilla.get(escena.clave)
		const bloque = origen ? convertirEscena(escena.tipo, origen.contenido) : null
		if (!bloque) throw new Error(`No hay contenido para la escena «${escena.etiqueta}» (${escena.clave}).`)
		return bloque
	})
	const r = validarBloques(salida)
	if (!r.ok) throw new Error(`La conversión de la narrativa produjo bloques inválidos: ${r.errores.map((e) => `${e.ruta} ${e.mensaje}`).join("; ")}`)
	return r.bloques
}
