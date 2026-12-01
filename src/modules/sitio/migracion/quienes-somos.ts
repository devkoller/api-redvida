import { nuevoId, validarBloques, type Bloque, type BloqueEntrada, type DocumentoRico } from "@redvida/bloques"

/**
 * Contenido inicial de la página «Quiénes somos» del constructor. Es un PUNTO DE PARTIDA para
 * que el equipo lo edite en Contenido › Páginas del sitio: los textos salen de la documentación
 * del proyecto (`HANDOFF.md` §1, pie del sitio) y las fichas del equipo traen datos de ejemplo
 * que hay que reemplazar (nombre, cargo, foto, semblanza) antes de publicar.
 *
 * ⚠️ Las cifras clínicas son las del guion de la landing: igual que ahí, deben revisarlas el
 * área médica y la jurídica antes de publicarse.
 */

type Nodo = Record<string, unknown>
const t = (text: string, marks?: Nodo[]): Nodo => (marks ? { type: "text", text, marks } : { type: "text", text })
const p = (...content: Nodo[]): Nodo => ({ type: "paragraph", content })
const h = (nivel: 2 | 3, texto: string): Nodo => ({ type: "heading", attrs: { level: nivel }, content: [t(texto)] })
const doc = (...content: Nodo[]) => ({ type: "doc", content }) as unknown as DocumentoRico
const negrita = [{ type: "bold" }]

const columna = (contenido: DocumentoRico) => ({
	id: nuevoId(),
	ancho: 4,
	estilo: "tarjeta",
	bloques: [{ id: nuevoId(), tipo: "texto", contenido }],
})

const PERSONA_EJEMPLO = (cargo: string) => ({
	id: nuevoId(),
	nombre: "Nombre de la persona",
	cargo,
	resumen: "Semblanza breve: formación, experiencia y qué hace en RedVida. (Texto de ejemplo: reemplácelo antes de publicar.)",
	detalleTitulo: "Trayectoria",
	detalle: doc(p(t("Detalle opcional que se lee en la ventana: grados, publicaciones, reconocimientos."))),
})

export function bloquesQuienesSomos(): Bloque[] {
	const bloques: BloqueEntrada[] = [
		{
			id: nuevoId(),
			tipo: "hero",
			antetitulo: "Quiénes somos",
			titulo: "Un registro de Jalisco para quien espera un trasplante",
			subtitulo:
				"RedVida es el Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas de Jalisco: personas que aceptan ser buscadas si algún día son compatibles con un paciente.",
			acciones: [
				{ id: nuevoId(), texto: "Registrarme como donador", enlace: { tipo: "ruta", ruta: "/registro" } },
				{ id: nuevoId(), texto: "Cómo funciona", enlace: { tipo: "ruta", ruta: "/mas-informacion" } },
			],
		},
		{
			id: nuevoId(),
			tipo: "texto",
			contenido: doc(
				h(2, "Qué es RedVida"),
				p(
					t("Una plataforma donde una persona se registra como "),
					t("donador voluntario", negrita),
					t(", se le tipifica su perfil HLA a partir de una muestra y, cuando un paciente necesita un trasplante, el equipo clínico busca a quién es compatible."),
				),
				p(
					t("Solo alrededor de 3 de cada 10 pacientes encuentran un donador compatible entre sus hermanos. Los demás dependen de registros de personas que no conocen. Cada persona que se suma aumenta la probabilidad de que alguien encuentre su coincidencia."),
				),
			),
		},
		{
			id: nuevoId(),
			tipo: "cifras",
			titulo: "Por qué existe",
			subtitulo: "Cifras de referencia del proyecto.",
			elementos: [
				{ id: nuevoId(), valor: "30 %", etiqueta: "encuentra donador entre sus hermanos" },
				{ id: nuevoId(), valor: "70 %", etiqueta: "depende de un donador no emparentado" },
				{ id: nuevoId(), valor: "~2 000", etiqueta: "trasplantes necesarios al año en México" },
			],
		},
		{
			id: nuevoId(),
			tipo: "seccion",
			titulo: "Nuestros compromisos",
			fondo: "suave",
			columnas: [
				columna(
					doc(
						h(3, "Tu identidad y tu genética, separadas"),
						p(t("Una búsqueda de compatibilidad devuelve códigos, nunca nombres. Revelar quién es un donador exige un permiso especial, una justificación y queda registrado.")),
					),
				),
				columna(
					doc(
						h(3, "Rigor clínico"),
						p(t("Una coincidencia es apoyo a la decisión médica, no un dictamen: las coincidencias de baja resolución se marcan como potenciales.")),
					),
				),
				columna(
					doc(
						h(3, "Voluntario y gratuito"),
						p(t("Registrarse no tiene costo y puedes retirarte cuando quieras. La donación es siempre altruista.")),
					),
				),
			],
		},
		{
			id: nuevoId(),
			tipo: "personas",
			titulo: "El equipo",
			presentacion: "ventana",
			elementos: [
				PERSONA_EJEMPLO("Responsable técnico"),
				PERSONA_EJEMPLO("Coordinación médica"),
				PERSONA_EJEMPLO("Laboratorio de histocompatibilidad (HLA)"),
				PERSONA_EJEMPLO("Protección de datos personales"),
			],
		},
		{
			id: nuevoId(),
			tipo: "texto",
			contenido: doc(
				h(2, "Respaldo institucional"),
				p(t("Proyecto financiado por FODECIJAL para Atender Retos Sociales 2026 — COECyTJAL. Folio estatal 12207.")),
			),
		},
		{
			id: nuevoId(),
			tipo: "destacado",
			variante: "marca",
			icono: "corazon",
			titulo: "Súmate al registro",
			texto: "Solo necesitas tu CURP y un correo electrónico. Toma alrededor de tres minutos.",
			boton: { texto: "Registrarme como donador", enlace: { tipo: "ruta", ruta: "/registro" } },
		},
	] as unknown as BloqueEntrada[]

	const r = validarBloques(bloques)
	if (!r.ok) throw new Error(`Contenido de «Quiénes somos» inválido: ${r.errores.map((e) => `${e.ruta} ${e.mensaje}`).join("; ")}`)
	return r.bloques
}
