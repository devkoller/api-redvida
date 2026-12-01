import { nuevoId, validarBloques, type Bloque, type TipoPublicacion } from "@redvida/bloques"

/**
 * Publicaciones DE EJEMPLO (`pnpm sitio:publicaciones-ejemplo`). Son ficticias y lo dicen en el
 * título: enlazan a example.org y no llevan DOI, para que nadie las tome por reales.
 * `personas` son los números de perfil (Persona 1, 2, 3) que las firman.
 */
export interface PublicacionEjemplo {
	titulo: string
	autores: string
	medio: string
	anio: number
	tipo: TipoPublicacion
	resumen: string
	personas: number[]
}

export const PUBLICACIONES_EJEMPLO: PublicacionEjemplo[] = [
	{
		titulo: "Registro de donadores no emparentados en el occidente de México (ejemplo)",
		autores: "Persona 1, Persona 2, Colaborador A",
		medio: "Revista de ejemplo de Hematología",
		anio: 2026,
		tipo: "articulo",
		resumen: "Publicación de ejemplo: describe la creación de un registro estatal de donadores voluntarios.",
		personas: [1, 2],
	},
	{
		titulo: "Tipificación HLA de alta resolución por NGS: experiencia de un laboratorio (ejemplo)",
		autores: "Persona 3, Persona 1",
		medio: "Revista de ejemplo de Inmunogenética",
		anio: 2025,
		tipo: "articulo",
		resumen: "Publicación de ejemplo sobre la puesta en marcha de la tipificación por secuenciación.",
		personas: [3, 1],
	},
	{
		titulo: "Donación de células madre: lo que hay que saber (ejemplo)",
		autores: "Persona 2",
		medio: "Sitio de divulgación de ejemplo",
		anio: 2025,
		tipo: "divulgacion",
		resumen: "Artículo de divulgación de ejemplo para el público general.",
		personas: [2],
	},
	{
		titulo: "Compatibilidad HLA en trasplante hematopoyético (capítulo de ejemplo)",
		autores: "Persona 1, Autor B",
		medio: "Libro de ejemplo de Medicina Transfusional",
		anio: 2024,
		tipo: "capitulo",
		resumen: "Capítulo de ejemplo sobre criterios de compatibilidad.",
		personas: [1],
	},
	{
		titulo: "Seudonimización de datos genéticos en registros de donadores (ponencia de ejemplo)",
		autores: "Persona 1, Persona 3",
		medio: "Congreso de ejemplo de Informática Médica",
		anio: 2024,
		tipo: "ponencia",
		resumen: "Ponencia de ejemplo sobre cómo separar identidad y perfil HLA.",
		personas: [1, 3],
	},
	{
		titulo: "Campañas universitarias de registro: resultados de un año (ejemplo)",
		autores: "Persona 2, Colaborador C",
		medio: "Revista de ejemplo de Salud Pública",
		anio: 2023,
		tipo: "articulo",
		resumen: "Publicación de ejemplo con los resultados de jornadas de registro en universidades.",
		personas: [2],
	},
]

/** Página «Publicaciones»: una entrada y la lista completa, por año, con resumen. */
export function bloquesPaginaPublicaciones(): Bloque[] {
	const r = validarBloques([
		{
			id: nuevoId(),
			tipo: "texto",
			contenido: {
				type: "doc",
				content: [{ type: "paragraph", content: [{ type: "text", text: "Artículos, capítulos y ponencias del equipo de RedVida." }] }],
			},
		},
		{ id: nuevoId(), tipo: "publicaciones", cantidad: 200, agrupar: "anio", mostrarResumen: true },
	])
	if (!r.ok) throw new Error("Página de publicaciones inválida.")
	return r.bloques
}

/** Bloque para el perfil de una persona: solo sus publicaciones. */
export function bloquePublicacionesDe(paginaId: number): Bloque {
	const r = validarBloques([{ id: nuevoId(), tipo: "publicaciones", titulo: "Publicaciones", autor: { paginaId }, cantidad: 50, agrupar: "ninguno" }])
	if (!r.ok || !r.bloques[0]) throw new Error("Bloque de publicaciones inválido.")
	return r.bloques[0]
}
