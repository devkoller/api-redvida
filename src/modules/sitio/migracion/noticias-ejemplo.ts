import { PDFDocument, StandardFonts, rgb } from "pdf-lib"
import sharp from "sharp"
import { nuevoId, validarBloques, type Bloque, type BloqueEntrada, type DocumentoRico } from "@redvida/bloques"

/**
 * Noticias DE EJEMPLO (`pnpm sitio:noticias-ejemplo`): muestran todo lo que lleva una noticia
 * —portada, texto con una imagen dentro, galería y documento— y cómo se ve la lista.
 * Las imágenes y el PDF se generan aquí: son ilustraciones de relleno, no fotos reales.
 */

type Nodo = Record<string, unknown>
const t = (text: string, marks?: Nodo[]): Nodo => (marks ? { type: "text", text, marks } : { type: "text", text })
const p = (...content: Nodo[]): Nodo => ({ type: "paragraph", content })
const h = (nivel: 2 | 3, texto: string): Nodo => ({ type: "heading", attrs: { level: nivel }, content: [t(texto)] })
const doc = (...content: Nodo[]) => ({ type: "doc", content }) as unknown as DocumentoRico
const imagenEnTexto = (archivoId: number, pie: string): Nodo => ({
	type: "image",
	attrs: { archivoId, ancho: "medio", alineacion: "derecha", pie },
})

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Ilustración de relleno (PNG): degradado de la marca, círculos suaves y un rótulo. */
export async function ilustracionEjemplo(rotulo: string, tono: string, ancho = 1200, alto = 630): Promise<Buffer> {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho} ${alto}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${tono}"/><stop offset="1" stop-color="#14141a"/></linearGradient></defs>
  <rect width="${ancho}" height="${alto}" fill="url(#g)"/>
  <circle cx="${ancho * 0.82}" cy="${alto * 0.3}" r="${alto * 0.32}" fill="#ffffff" fill-opacity="0.10"/>
  <circle cx="${ancho * 0.7}" cy="${alto * 0.78}" r="${alto * 0.18}" fill="#ffffff" fill-opacity="0.08"/>
  <text x="${ancho * 0.06}" y="${alto * 0.86}" font-family="Helvetica, Arial, sans-serif" font-size="${Math.round(alto * 0.08)}" font-weight="700" fill="#ffffff" fill-opacity="0.92">${escapar(rotulo)}</text>
  <text x="${ancho * 0.06}" y="${alto * 0.14}" font-family="Helvetica, Arial, sans-serif" font-size="${Math.round(alto * 0.045)}" fill="#ffffff" fill-opacity="0.7">IMAGEN DE EJEMPLO</text>
</svg>`
	return sharp(Buffer.from(svg)).png().toBuffer()
}

/** PDF de relleno de una hoja, para el bloque de documentos. */
export async function pdfEjemplo(titulo: string): Promise<Buffer> {
	const pdf = await PDFDocument.create()
	const hoja = pdf.addPage([612, 792])
	const fuente = await pdf.embedFont(StandardFonts.HelveticaBold)
	const normal = await pdf.embedFont(StandardFonts.Helvetica)
	hoja.drawText(titulo, { x: 60, y: 700, size: 20, font: fuente, color: rgb(0.48, 0.05, 0.12) })
	hoja.drawText("Documento de ejemplo generado para mostrar la seccion de noticias.", { x: 60, y: 660, size: 12, font: normal })
	hoja.drawText("Reemplacelo por el documento real desde la Biblioteca del sitio.", { x: 60, y: 640, size: 12, font: normal })
	return Buffer.from(await pdf.save())
}

export interface DatosNoticia {
	titulo: string
	slug: string
	resumen: string
	firma: string
	fecha: string
	tono: string
	parrafos: string[]
}

export const NOTICIAS_EJEMPLO: DatosNoticia[] = [
	{
		titulo: "Jornada de registro en el Centro Universitario de Ciencias de la Salud",
		slug: "jornada-de-registro-cucs",
		resumen: "Más de 200 estudiantes se sumaron al registro de donadores voluntarios en una sola mañana. (Noticia de ejemplo.)",
		firma: "Equipo RedVida",
		fecha: "2026-11-18",
		tono: "#7B0D1E",
		parrafos: [
			"Durante la jornada, el equipo de RedVida explicó qué son las células madre hematopoyéticas, cómo se hace la toma de muestra con un hisopo bucal y por qué cada registro aumenta la posibilidad de que un paciente encuentre a su donador.",
			"Los asistentes resolvieron sus dudas con personal médico y completaron su registro en línea en unos minutos. Este texto es de ejemplo: muestra cómo se combina el texto con una imagen a un lado.",
		],
	},
	{
		titulo: "RedVida presenta su boletín trimestral",
		slug: "boletin-trimestral",
		resumen: "Cifras del registro, actividades del trimestre y próximas jornadas. Descarga el boletín completo en PDF. (Noticia de ejemplo.)",
		firma: "Coordinación de comunicación",
		fecha: "2026-11-05",
		tono: "#123C4A",
		parrafos: [
			"El boletín reúne el avance del registro, las campañas realizadas y las fechas de las próximas jornadas de toma de muestra.",
			"Al final de esta noticia está el documento completo para consultarlo o descargarlo. Texto de ejemplo.",
		],
	},
	{
		titulo: "Capacitación al personal de laboratorio en tipificación HLA",
		slug: "capacitacion-laboratorio-hla",
		resumen: "El personal del laboratorio actualizó sus procedimientos de tipificación de alta resolución. (Noticia de ejemplo.)",
		firma: "Laboratorio de histocompatibilidad",
		fecha: "2026-10-22",
		tono: "#5B2A86",
		parrafos: [
			"La capacitación abordó la recepción de muestras, su trazabilidad y la interpretación de resultados de tipificación HLA.",
			"Una galería con imágenes de la sesión acompaña esta nota. Texto de ejemplo.",
		],
	},
]

export function bloquesNoticia(d: DatosNoticia, ids: { enTexto: number; galeria: number[]; pdf: number }): Bloque[] {
	const bloques: BloqueEntrada[] = [
		{
			id: nuevoId(),
			tipo: "texto",
			contenido: doc(p(t(d.parrafos[0] ?? "")), imagenEnTexto(ids.enTexto, "Imagen dentro del texto (ejemplo)."), p(t(d.parrafos[1] ?? ""))),
		},
		{
			id: nuevoId(),
			tipo: "galeria",
			titulo: "Galería",
			modo: "cuadricula",
			columnas: 3,
			elementos: ids.galeria.map((archivoId, i) => ({ id: nuevoId(), imagen: { archivoId }, pie: `Imagen ${i + 1} de la galería (ejemplo)` })),
		},
		{
			id: nuevoId(),
			tipo: "documentos",
			titulo: "Documentos",
			modo: "lista",
			grupos: [{ id: nuevoId(), archivos: [{ archivoId: ids.pdf }] }],
		},
	] as unknown as BloqueEntrada[]
	const r = validarBloques(bloques)
	if (!r.ok) throw new Error(`Noticia de ejemplo inválida: ${r.errores.map((e) => `${e.ruta} ${e.mensaje}`).join("; ")}`)
	return r.bloques
}

/** Bloques de la página «Noticias»: una entrada y la lista (todas las publicadas). */
export function bloquesPaginaNoticias(paginaId: number): Bloque[] {
	const r = validarBloques([
		{
			id: nuevoId(),
			tipo: "texto",
			contenido: doc(p(t("Noticias, boletines y actividades de RedVida."))),
		},
		{ id: nuevoId(), tipo: "noticias", origen: { paginaId }, cantidad: 24, presentacion: "tarjetas", verTodas: false },
	])
	if (!r.ok) throw new Error("Página de noticias inválida.")
	return r.bloques
}

/** Bloque para la portada: las 3 más recientes y «Ver todas». */
export function bloqueNoticiasPortada(paginaId: number): Bloque {
	const r = validarBloques([
		{ id: nuevoId(), tipo: "noticias", titulo: "Noticias recientes", origen: { paginaId }, cantidad: 3, presentacion: "tarjetas", verTodas: true },
	])
	if (!r.ok || !r.bloques[0]) throw new Error("Bloque de noticias inválido.")
	return r.bloques[0]
}
