import { parseDocument } from "htmlparser2"
import type { ChildNode, Element } from "domhandler"
import {
	documentoVacio,
	esRutaInterna,
	esUrlExterna,
	NOMBRES_ICONO,
	nuevoId,
	validarBloques,
	type Bloque,
	type BloqueEntrada,
	type DocumentoRico,
	type Enlace,
	type NombreIcono,
} from "@redvida/bloques"

/**
 * Convierte los bloques del CMS anterior (007/020: `hero`, `texto`, `faq`, `cta`…) al formato del
 * constructor (`@redvida/bloques`). Es PURO: no toca la base ni el disco. Las imágenes se
 * resuelven con el callback `imagen`, que el script de migración implementa subiendo el archivo
 * a la biblioteca; sin él (contenido de respaldo del bundle) las imágenes se omiten.
 *
 * Equivalencias (lo que no tiene par exacto se arma con columnas y bloques de texto):
 *   hero            → hero (cta → acción; la nota se suma al subtítulo)
 *   texto           → título + texto
 *   texto_imagen    → sección de 2 columnas (texto | imagen)
 *   estadisticas    → cifras (la descripción, como texto previo)
 *   timeline        → cronología ("Paso 1", "Paso 2"…)
 *   tarjetas        → secciones de hasta 4 columnas con estilo tarjeta (el bloque `tarjetas`
 *                     nuevo exige un enlace por tarjeta y las viejas no lo tienen)
 *   testimonios     → secciones de columnas tarjeta con la cita
 *   faq             → acordeón
 *   cta             → destacado de marca con botón
 *   galeria         → galería
 *   manifiesto      → título centrado con subtítulo
 *   texto_apartados → título + texto con subtítulos
 *   lista           → título + texto con viñetas
 *   cierre          → título centrado con subtítulo
 *   html            → texto (solo lo que pasa la lista blanca del texto enriquecido)
 *
 * Los campos de navegación del CMS anterior (`ancla`, `nav`, `capitulo`) no tienen equivalente:
 * el menú del sitio nuevo es el árbol de páginas.
 */

export interface BloqueCmsAnterior {
	tipo: string
	contenido: Record<string, unknown>
}

export interface OpcionesConversion {
	/** Imagen por URL (`/fotos/x.jpg`) o por id de `rv_cms_media` → id en la biblioteca nueva. */
	imagen?: (ref: { url?: string | null; mediaId?: number | null; alt?: string | null }) => Promise<number | null>
}

export interface ResultadoConversionCms {
	bloques: Bloque[]
	avisos: string[]
}

/* ── HTML saneado → documento de tiptap ──────────────────────────────────────────────────── */

type Marca = { type: "bold" | "italic" | "underline" } | { type: "link"; attrs: { href: string } }
type EnLinea = { type: "text"; text: string; marks?: Marca[] } | { type: "hardBreak" }
type NodoDoc = Record<string, unknown>

/** href viejo → href que admite el texto enriquecido nuevo, o null (el enlace se pierde, el texto no). */
export function hrefNuevo(href: string | undefined): string | null {
	const v = (href ?? "").trim()
	if (!v) return null
	if (/^mailto:/i.test(v)) return v
	if (esRutaInterna(v)) return v
	if (esUrlExterna(v)) return v
	return null
}

function enLinea(nodos: ChildNode[], marcas: Marca[] = []): EnLinea[] {
	const salida: EnLinea[] = []
	for (const n of nodos) {
		if (n.type === "text") {
			const texto = (n as unknown as { data: string }).data.replace(/\s+/g, " ")
			if (texto) salida.push(marcas.length ? { type: "text", text: texto, marks: marcas } : { type: "text", text: texto })
			continue
		}
		if (n.type !== "tag") continue
		const el = n as Element
		const nombre = el.name.toLowerCase()
		if (nombre === "br") {
			salida.push({ type: "hardBreak" })
			continue
		}
		const extra: Marca[] = []
		if (nombre === "strong" || nombre === "b") extra.push({ type: "bold" })
		if (nombre === "em" || nombre === "i") extra.push({ type: "italic" })
		if (nombre === "u") extra.push({ type: "underline" })
		if (nombre === "a") {
			const href = hrefNuevo(el.attribs?.href)
			if (href) extra.push({ type: "link", attrs: { href } })
		}
		salida.push(...enLinea(el.children, [...marcas, ...extra.filter((m) => !marcas.some((x) => x.type === m.type))]))
	}
	return salida
}

/** Recorta espacios al inicio/fin del párrafo y quita textos vacíos. */
function limpiarLinea(contenido: EnLinea[]): EnLinea[] {
	const c = [...contenido]
	while (c[0]?.type === "hardBreak") c.shift()
	while (c[c.length - 1]?.type === "hardBreak") c.pop()
	const primero = c[0]
	if (primero?.type === "text") primero.text = primero.text.replace(/^\s+/, "")
	const ultimo = c[c.length - 1]
	if (ultimo?.type === "text") ultimo.text = ultimo.text.replace(/\s+$/, "")
	return c.filter((x) => x.type !== "text" || x.text.length > 0)
}

function parrafo(contenido: EnLinea[]): NodoDoc | null {
	const c = limpiarLinea(contenido)
	return c.length ? { type: "paragraph", content: c } : null
}

function bloquesDoc(nodos: ChildNode[]): NodoDoc[] {
	const salida: NodoDoc[] = []
	let suelto: ChildNode[] = []
	const cerrarSuelto = () => {
		const p = parrafo(enLinea(suelto))
		if (p) salida.push(p)
		suelto = []
	}
	for (const n of nodos) {
		if (n.type !== "tag") {
			suelto.push(n)
			continue
		}
		const el = n as Element
		const nombre = el.name.toLowerCase()
		if (nombre === "p" || nombre === "div") {
			cerrarSuelto()
			const p = parrafo(enLinea(el.children))
			if (p) salida.push(p)
		} else if (nombre === "h2" || nombre === "h3" || nombre === "h4") {
			cerrarSuelto()
			const c = limpiarLinea(enLinea(el.children))
			if (c.length) salida.push({ type: "heading", attrs: { level: nombre === "h4" ? 4 : 3 }, content: c })
		} else if (nombre === "ul" || nombre === "ol") {
			cerrarSuelto()
			const items = el.children
				.filter((x): x is Element => x.type === "tag" && (x as Element).name.toLowerCase() === "li")
				.map((li) => {
					const internos = bloquesDoc(li.children)
					return { type: "listItem", content: internos.length ? internos : [{ type: "paragraph" }] }
				})
			if (items.length) salida.push({ type: nombre === "ul" ? "bulletList" : "orderedList", content: items })
		} else {
			suelto.push(n)
		}
	}
	cerrarSuelto()
	return salida
}

/** HTML del CMS anterior (lista blanca de `sanitizarRico`) → documento de tiptap. */
export function htmlADocumento(html: string | null | undefined): DocumentoRico {
	if (!html || !html.trim()) return documentoVacio()
	const dom = parseDocument(html)
	const contenido = bloquesDoc(dom.children)
	return contenido.length ? ({ type: "doc", content: contenido } as unknown as DocumentoRico) : documentoVacio()
}

/** HTML → texto plano (para campos de una línea: subtítulos, descripciones). */
export function htmlATexto(html: unknown, max?: number): string {
	if (typeof html !== "string" || !html.trim()) return ""
	const dom = parseDocument(html.replace(/<\/(p|li|h3|h4)>/gi, " </$1>").replace(/<br\s*\/?>/gi, " "))
	const partes: string[] = []
	const recorrer = (nodos: ChildNode[]) => {
		for (const n of nodos) {
			if (n.type === "text") partes.push((n as unknown as { data: string }).data)
			else if (n.type === "tag") recorrer((n as Element).children)
		}
	}
	recorrer(dom.children)
	const texto = partes.join("").replace(/\s+/g, " ").trim()
	return max && texto.length > max ? `${texto.slice(0, max - 1).trimEnd()}…` : texto
}

/** Documento con un subtítulo (h3) y el cuerpo. */
export function documentoConTitulo(titulo: string | undefined, html: string | undefined): DocumentoRico {
	const cuerpo = htmlADocumento(html)
	if (!titulo) return cuerpo
	const encabezado = { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: titulo }] }
	const resto = (cuerpo as unknown as { content: NodoDoc[] }).content.filter((n) => n.type !== "paragraph" || n.content)
	return { type: "doc", content: [encabezado, ...resto] } as unknown as DocumentoRico
}

/* ── Utilidades de campos ─────────────────────────────────────────────────────────────────── */

export const txt = (v: unknown, max = 400): string => {
	const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""
	return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}
export const opc = (v: unknown, max = 400): string | undefined => txt(v, max) || undefined

/** URL del CMS anterior → enlace nuevo. */
export function enlaceDesdeUrl(url: unknown): Enlace | null {
	const v = typeof url === "string" ? url.trim() : ""
	if (!v) return null
	if (esRutaInterna(v)) return { tipo: "ruta", ruta: v }
	if (esUrlExterna(v)) return { tipo: "externo", url: v }
	return null
}

/** Nombre de ícono de lucide (`Heart`, `dna`, `ShieldCheck`) → ícono del catálogo cerrado. */
export function iconoNuevo(nombre: unknown): NombreIcono | undefined {
	const n = String(nombre ?? "")
		.replace(/([a-z])([A-Z])/g, "$1-$2")
		.toLowerCase()
		.replace(/[^a-z-]/g, "")
	if (!n) return undefined
	const tabla: Array<[RegExp, NombreIcono]> = [
		[/heart/, "corazon"],
		[/droplet|drop/, "gota"],
		[/dna|microscope|test-tube|flask/, "adn"],
		[/check|badge/, "verificado"],
		[/smile|hand/, "sonrisa"],
		[/star|sparkle|award/, "estrella"],
		[/user|people/, "usuarios"],
		[/calendar/, "calendario"],
		[/clock|timer|hourglass/, "reloj"],
		[/shield|lock/, "escudo"],
		[/file|clipboard/, "documento"],
		[/search/, "busqueda"],
		[/hospital|stethoscope|activity|syringe/, "hospital"],
		[/building|landmark/, "edificio"],
		[/info|help/, "informacion"],
		[/alert|triangle/, "alerta"],
		[/mail/, "correo"],
		[/phone/, "telefono"],
		[/map|pin/, "ubicacion"],
		[/book/, "libro"],
		[/chart|trending/, "grafica"],
		[/graduation|school/, "capacitacion"],
		[/scale|gavel/, "balanza"],
		[/history|rotate/, "historia"],
		[/folder/, "carpeta"],
		[/archive/, "archivo"],
	]
	const directo = (NOMBRES_ICONO as readonly string[]).includes(n) ? (n as NombreIcono) : undefined
	return directo ?? tabla.find(([re]) => re.test(n))?.[1]
}

/** Columnas de igual ancho (1 a 4) en la rejilla de 12: 12, 6+6, 4+4+4, 3+3+3+3. */
function anchosIguales(n: number): number[] {
	return Array.from({ length: n }, () => 12 / n)
}

function trozos<T>(lista: T[], tamano: number): T[][] {
	const salida: T[][] = []
	for (let i = 0; i < lista.length; i += tamano) salida.push(lista.slice(i, i + tamano))
	return salida
}

function seccionDeTarjetas(titulo: string | undefined, elementos: DocumentoRico[]): BloqueEntrada[] {
	return trozos(elementos, elementos.length === 4 ? 4 : 3).map((grupo, i) => {
		const anchos = anchosIguales(grupo.length)
		return {
			id: nuevoId(),
			tipo: "seccion",
			...(i === 0 && titulo ? { titulo } : {}),
			columnas: grupo.map((doc, j) => ({
				id: nuevoId(),
				ancho: anchos[j] ?? 12 / grupo.length,
				estilo: "tarjeta",
				bloques: [{ id: nuevoId(), tipo: "texto", contenido: doc }],
			})),
		} as unknown as BloqueEntrada
	})
}

/* ── Conversión ───────────────────────────────────────────────────────────────────────────── */

export async function convertirBloquesCms(
	anteriores: BloqueCmsAnterior[],
	opciones: OpcionesConversion = {},
): Promise<ResultadoConversionCms> {
	const avisos: string[] = []
	const salida: BloqueEntrada[] = []
	const imagen = async (url: unknown, mediaId: unknown, alt?: string | null) => {
		if (!opciones.imagen) return null
		const u = typeof url === "string" && url.trim() ? url.trim() : null
		const m = typeof mediaId === "number" && mediaId > 0 ? mediaId : null
		if (!u && !m) return null
		const id = await opciones.imagen({ url: u, mediaId: m, alt: alt ?? null })
		if (!id) avisos.push(`No se pudo importar la imagen ${u ?? `#${m}`}.`)
		return id
	}
	const titulo = (texto: string, extra: Record<string, unknown> = {}) =>
		salida.push({ id: nuevoId(), tipo: "titulo", texto: txt(texto, 200), ...extra } as unknown as BloqueEntrada)
	const texto = (doc: DocumentoRico) => {
		const vacio = !(doc as unknown as { content: NodoDoc[] }).content.some((n) => n.content)
		if (!vacio) salida.push({ id: nuevoId(), tipo: "texto", contenido: doc } as unknown as BloqueEntrada)
	}

	for (const [indice, b] of anteriores.entries()) {
		const c = b.contenido ?? {}
		const n = indice + 1
		switch (b.tipo) {
			case "hero": {
				const imagenId = await imagen(c.imagen_url, c.imagen_id, txt(c.titulo, 300))
				const enlace = enlaceDesdeUrl(c.cta_url)
				const base = htmlATexto(c.subtitulo)
				const nota = txt(c.nota)
				const subtitulo = base && nota ? `${base}${/[.!?…]$/.test(base) ? "" : "."} ${nota}` : base || nota
				salida.push({
					id: nuevoId(),
					tipo: "hero",
					antetitulo: opc(c.antetitulo, 120),
					titulo: txt(c.titulo, 200),
					subtitulo: subtitulo ? txt(subtitulo, 400) : undefined,
					...(imagenId ? { imagen: { archivoId: imagenId } } : {}),
					acciones: enlace && txt(c.cta_texto) ? [{ id: nuevoId(), texto: txt(c.cta_texto, 60), enlace }] : [],
				} as unknown as BloqueEntrada)
				break
			}
			case "texto":
				if (txt(c.titulo)) titulo(String(c.titulo))
				texto(htmlADocumento(c.contenido as string))
				break
			case "texto_imagen": {
				const imagenId = await imagen(c.imagen_url, c.imagen_id, txt(c.titulo, 300))
				const columnaTexto = {
					id: nuevoId(),
					ancho: imagenId ? 7 : 12,
					alineacion: "centro",
					bloques: [{ id: nuevoId(), tipo: "texto", contenido: documentoConTitulo(opc(c.titulo, 200), c.contenido as string) }],
				}
				const columnas: Array<Record<string, unknown>> = [columnaTexto]
				if (imagenId) {
					const columnaImagen = {
						id: nuevoId(),
						ancho: 5,
						alineacion: "centro",
						bloques: [{ id: nuevoId(), tipo: "imagen", imagen: { archivoId: imagenId } }],
					}
					if (c.posicion_imagen === "izquierda") columnas.unshift(columnaImagen)
					else columnas.push(columnaImagen)
				}
				salida.push({ id: nuevoId(), tipo: "seccion", columnas } as unknown as BloqueEntrada)
				break
			}
			case "estadisticas": {
				const cifras = Array.isArray(c.cifras) ? (c.cifras as Record<string, unknown>[]) : []
				if (htmlATexto(c.descripcion)) {
					if (txt(c.titulo)) titulo(String(c.titulo))
					texto(htmlADocumento(c.descripcion as string))
				}
				if (cifras.length)
					salida.push({
						id: nuevoId(),
						tipo: "cifras",
						titulo: htmlATexto(c.descripcion) ? undefined : opc(c.titulo, 200),
						elementos: cifras.map((x) => ({ id: nuevoId(), valor: txt(x.valor, 20), etiqueta: txt(x.etiqueta, 120) })),
					} as unknown as BloqueEntrada)
				break
			}
			case "timeline": {
				const pasos = Array.isArray(c.pasos) ? (c.pasos as Record<string, unknown>[]) : []
				if (htmlATexto(c.descripcion)) {
					if (txt(c.titulo)) titulo(String(c.titulo))
					texto(htmlADocumento(c.descripcion as string))
				}
				if (pasos.length)
					salida.push({
						id: nuevoId(),
						tipo: "cronologia",
						titulo: htmlATexto(c.descripcion) ? undefined : opc(c.titulo, 200),
						elementos: pasos.map((p, i) => ({
							id: nuevoId(),
							fecha: `Paso ${i + 1}`,
							titulo: txt(p.titulo, 150),
							texto: opc(htmlATexto(p.texto), 600),
						})),
					} as unknown as BloqueEntrada)
				break
			}
			case "tarjetas": {
				const tarjetas = Array.isArray(c.tarjetas) ? (c.tarjetas as Record<string, unknown>[]) : []
				if (htmlATexto(c.descripcion)) {
					if (txt(c.titulo)) titulo(String(c.titulo))
					texto(htmlADocumento(c.descripcion as string))
				}
				salida.push(
					...seccionDeTarjetas(
						htmlATexto(c.descripcion) ? undefined : opc(c.titulo, 200),
						tarjetas.map((t) => documentoConTitulo(opc(t.titulo, 120), t.texto as string)),
					),
				)
				break
			}
			case "testimonios": {
				const lista = Array.isArray(c.testimonios) ? (c.testimonios as Record<string, unknown>[]) : []
				salida.push(
					...seccionDeTarjetas(
						opc(c.titulo, 200),
						lista.map((t) => {
							const cita = htmlADocumento(t.cita as string) as unknown as { content: NodoDoc[] }
							const autor = [txt(t.autor, 120), txt(t.rol, 120)].filter(Boolean).join(", ")
							const pie = { type: "paragraph", content: [{ type: "text", text: `— ${autor}`, marks: [{ type: "bold" }] }] }
							const enCursiva = cita.content.map((nodo) =>
								nodo.type === "paragraph" && Array.isArray(nodo.content)
									? {
											...nodo,
											content: (nodo.content as EnLinea[]).map((x) =>
												x.type === "text" ? { ...x, marks: [...(x.marks ?? []), { type: "italic" }] } : x,
											),
										}
									: nodo,
							)
							return { type: "doc", content: [...enCursiva, pie] } as unknown as DocumentoRico
						}),
					),
				)
				break
			}
			case "faq": {
				const preguntas = Array.isArray(c.preguntas) ? (c.preguntas as Record<string, unknown>[]) : []
				if (preguntas.length)
					salida.push({
						id: nuevoId(),
						tipo: "acordeon",
						titulo: opc(c.titulo, 200),
						elementos: preguntas.map((p) => ({
							id: nuevoId(),
							titulo: txt(p.pregunta, 200),
							contenido: htmlADocumento(p.respuesta as string),
						})),
					} as unknown as BloqueEntrada)
				break
			}
			case "cta": {
				const enlace = enlaceDesdeUrl(c.cta_url)
				const cuerpo = [htmlATexto(c.texto), txt(c.nota)].filter(Boolean).join(" ")
				salida.push({
					id: nuevoId(),
					tipo: "destacado",
					variante: "marca",
					icono: "corazon",
					titulo: txt(c.titulo, 200),
					texto: cuerpo ? txt(cuerpo, 600) : undefined,
					...(enlace && txt(c.cta_texto) ? { boton: { texto: txt(c.cta_texto, 60), enlace } } : {}),
				} as unknown as BloqueEntrada)
				break
			}
			case "galeria": {
				const imagenes = Array.isArray(c.imagenes) ? (c.imagenes as Record<string, unknown>[]) : []
				const elementos = []
				for (const im of imagenes) {
					const id = await imagen(null, im.imagen_id, txt(im.pie, 300))
					if (id) elementos.push({ id: nuevoId(), imagen: { archivoId: id }, pie: opc(im.pie, 200) })
				}
				if (elementos.length)
					salida.push({ id: nuevoId(), tipo: "galeria", titulo: opc(c.titulo, 200), elementos } as unknown as BloqueEntrada)
				break
			}
			case "manifiesto":
				titulo(String(c.texto ?? ""), { alineacion: "centro", subtitulo: opc(htmlATexto(c.pie), 400) })
				break
			case "cierre":
				titulo(String(c.titulo ?? ""), { alineacion: "centro", subtitulo: opc(htmlATexto(c.texto), 400) })
				break
			case "texto_apartados": {
				titulo(String(c.titulo ?? ""))
				const entrada = htmlADocumento(c.entrada as string) as unknown as { content: NodoDoc[] }
				const apartados = Array.isArray(c.apartados) ? (c.apartados as Record<string, unknown>[]) : []
				const partes = [
					...entrada.content.filter((x) => x.content),
					...apartados.flatMap((a) => (documentoConTitulo(opc(a.subtitulo, 160), a.texto as string) as unknown as { content: NodoDoc[] }).content),
				]
				texto({ type: "doc", content: partes } as unknown as DocumentoRico)
				break
			}
			case "lista": {
				titulo(String(c.titulo ?? ""))
				const descripcion = (htmlADocumento(c.descripcion as string) as unknown as { content: NodoDoc[] }).content.filter((x) => x.content)
				const puntos = (Array.isArray(c.puntos) ? (c.puntos as unknown[]) : []).map((p) =>
					typeof p === "string" ? p : String((p as Record<string, unknown>)?.texto ?? ""),
				)
				const items = puntos
					.map((p) => (htmlADocumento(p) as unknown as { content: NodoDoc[] }).content.filter((x) => x.content))
					.filter((x) => x.length)
					.map((content) => ({ type: "listItem", content }))
				const nota = txt(c.nota, 300)
				texto({
					type: "doc",
					content: [
						...descripcion,
						...(items.length ? [{ type: "bulletList", content: items }] : []),
						...(nota ? [{ type: "paragraph", content: [{ type: "text", text: nota, marks: [{ type: "italic" }] }] }] : []),
					],
				} as unknown as DocumentoRico)
				break
			}
			case "html":
				avisos.push(`Bloque ${n} (HTML libre): se conservó solo el texto con formato básico; revísalo.`)
				texto(htmlADocumento(String(c.html ?? "")))
				break
			default:
				avisos.push(`Bloque ${n}: el tipo "${b.tipo}" no tiene equivalente y se omitió.`)
		}
	}

	// Iconos de las tarjetas del CMS anterior: el texto de las columnas no los lleva; se avisa
	// para que el equipo decida si cambia esas columnas por un bloque de tarjetas con enlace.
	if (anteriores.some((b) => b.tipo === "tarjetas" && JSON.stringify(b.contenido).includes('"icono"')))
		avisos.push("Las tarjetas pasaron a columnas de texto: sus íconos no se conservan.")

	const r = validarBloques(salida)
	if (!r.ok) {
		const detalle = r.errores.map((e) => `${e.ruta ?? ""} ${e.mensaje}`.trim()).join("; ")
		throw new Error(`La conversión produjo bloques inválidos: ${detalle}`)
	}
	return { bloques: r.bloques, avisos }
}
