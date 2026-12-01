import sharp from "sharp"
import { nuevoId, validarBloques, type Bloque, type BloqueEntrada, type DocumentoRico } from "@redvida/bloques"

/**
 * Perfiles DE EJEMPLO para mostrar cómo queda la página propia de una persona del equipo
 * (`pnpm sitio:perfiles-ejemplo`). Mismo diseño que el componente «Perfil de una persona»:
 * foto, nombre, cargo y semblanza en dos columnas; trayectoria abajo; botón de regreso.
 */

type Nodo = Record<string, unknown>
const t = (text: string, marks?: Nodo[]): Nodo => (marks ? { type: "text", text, marks } : { type: "text", text })
const p = (...content: Nodo[]): Nodo => ({ type: "paragraph", content })
const h = (nivel: 2 | 3, texto: string): Nodo => ({ type: "heading", attrs: { level: nivel }, content: [t(texto)] })
const vinetas = (...items: string[]): Nodo => ({ type: "bulletList", content: items.map((x) => ({ type: "listItem", content: [p(t(x))] })) })
const doc = (...content: Nodo[]) => ({ type: "doc", content }) as unknown as DocumentoRico

/** Colores de los avatares de ejemplo (tonos de la marca). */
const TONOS = ["#7B0D1E", "#CA3800", "#123C4A", "#5B2A86"]

/** Retrato de ejemplo: un cuadrado con la silueta y el número de la persona (PNG 600×600). */
export async function avatarEjemplo(numero: number): Promise<Buffer> {
	const tono = TONOS[(numero - 1) % TONOS.length]
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${tono}"/><stop offset="1" stop-color="#1b1b1f"/></linearGradient></defs>
  <rect width="600" height="600" fill="url(#g)"/>
  <circle cx="300" cy="235" r="105" fill="#ffffff" fill-opacity="0.85"/>
  <path d="M110 560c18-120 100-190 190-190s172 70 190 190z" fill="#ffffff" fill-opacity="0.85"/>
  <text x="300" y="268" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="96" font-weight="700" fill="${tono}">${numero}</text>
</svg>`
	return sharp(Buffer.from(svg)).png().toBuffer()
}

export function bloquesPerfil(datos: { nombre: string; cargo: string; fotoId: number; volverPaginaId: number }): Bloque[] {
	const bloques: BloqueEntrada[] = [
		{
			id: nuevoId(),
			tipo: "seccion",
			fondo: "suave",
			espaciado: "amplio",
			columnas: [
				{
					id: nuevoId(),
					ancho: 4,
					alineacion: "centro",
					estilo: "simple",
					ordenMovil: 1,
					bloques: [{ id: nuevoId(), tipo: "imagen", imagen: { archivoId: datos.fotoId }, ancho: "completo" }],
				},
				{
					id: nuevoId(),
					ancho: 8,
					alineacion: "centro",
					estilo: "simple",
					bloques: [
						{
							id: nuevoId(),
							tipo: "texto",
							contenido: doc(
								h(2, datos.nombre),
								p(t(datos.cargo, [{ type: "bold" }])),
								p(t("Semblanza de ejemplo: aquí va quién es, su formación y qué hace en RedVida. Este perfil es una muestra; reemplace los textos y la foto por los de la persona real.")),
							),
						},
					],
				},
			],
		},
		{
			id: nuevoId(),
			tipo: "texto",
			contenido: doc(
				h(3, "Trayectoria"),
				vinetas("Formación académica (ejemplo)", "Experiencia profesional (ejemplo)", "Publicaciones o reconocimientos (ejemplo)"),
			),
		},
		{
			id: nuevoId(),
			tipo: "boton",
			texto: "Volver a Quiénes somos",
			enlace: { tipo: "pagina", paginaId: datos.volverPaginaId },
			variante: "secundario",
		},
	] as unknown as BloqueEntrada[]
	const r = validarBloques(bloques)
	if (!r.ok) throw new Error(`Perfil de ejemplo inválido: ${r.errores.map((e) => `${e.ruta} ${e.mensaje}`).join("; ")}`)
	return r.bloques
}
