import { z } from "zod"

import { sanitizarHtmlAvanzado, sanitizarRico, sanitizarTexto, sanitizarUrl } from "./sanitizar"

/**
 * Esquemas del contenido de cada tipo de bloque.
 *
 * **Un bloque cuyo contenido no valida no se guarda.** Es lo que garantiza que
 * el snapshot publicado nunca contenga un bloque malformado: el sitio público
 * lee ese snapshot a ciegas y no puede permitirse defenderse de datos rotos.
 *
 * La sanitización va dentro del propio esquema, con `.transform()`. Ponerla
 * aparte dejaría abierta la posibilidad de que alguien valide sin sanitizar; de
 * este modo pasar por el esquema **es** sanitizar.
 *
 * El frontend valida contra estos mismos tipos. Al agregar un tipo de bloque
 * hay que actualizar también `ck_rv_cms_bloque_tipo` con una migración (ver 020).
 */

const texto = (max = 300) =>
	z
		.string()
		.transform(sanitizarTexto)
		.pipe(z.string().max(max, `No puede exceder ${max} caracteres`))

const textoOpcional = (max = 300) =>
	z
		.string()
		.optional()
		.default("")
		.transform(sanitizarTexto)
		.pipe(z.string().max(max))

const rico = (max = 4000) =>
	z.string().optional().default("").transform(sanitizarRico).pipe(z.string().max(max))

const url = () => z.string().optional().default("").transform(sanitizarUrl)

const imagenId = z.union([z.number().int().positive(), z.null()]).optional().default(null)

/**
 * Foto por URL directa, para los bloques que hoy necesitan una imagen antes de
 * que exista una biblioteca de medios pública que resuelva `imagen_id` a una
 * ruta servible (`imagen_id` queda reservado para eso; hoy ninguna consulta lo
 * traduce a URL). Mientras tanto, una ruta bajo `/` como
 * `/fotos/hero-laboratorio.jpg` cumple igual y es lo que ya se usa para el
 * logo del sitio.
 */
const imagenUrl = url()

/**
 * Campos de navegación, comunes a todos los tipos de bloque.
 *
 * `ancla` es el id con el que la sección queda enlazable (`/#requisitos`) y
 * `nav` la etiqueta corta con la que aparece en el menú. Un bloque sin `nav`
 * se publica igual: simplemente no entra al menú.
 *
 * El ancla se normaliza a slug aquí y no en el cliente. Si el navegador
 * recibiera "Requisitos ✓" como id, `getElementById` seguiría encontrándolo
 * pero la URL compartida se rompería al codificarse; normalizando al guardar,
 * el snapshot publicado solo contiene anclas que sobreviven a un copiar y pegar.
 */
const ancla = z
	.string()
	.optional()
	.default("")
	.transform(sanitizarTexto)
	.transform((valor) =>
		valor
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, ""),
	)
	.pipe(z.string().max(80))

/**
 * `capitulo` es el rótulo de capítulo de la landing narrativa («01 · Qué es
 * RedVida»). Las demás páginas lo ignoran.
 */
const NAVEGACION = { ancla, nav: textoOpcional(40), capitulo: textoOpcional(80) }

// -----------------------------------------------------------------------------

export const bloqueHero = z.object({
	/** Línea corta sobre el título («Registro público de donadores · Jalisco»). */
	antetitulo: textoOpcional(120),
	titulo: texto(200),
	subtitulo: rico(800),
	cta_texto: textoOpcional(60),
	cta_url: url(),
	imagen_id: imagenId,
	imagen_url: imagenUrl,
	nota: textoOpcional(160),
})

export const bloqueTexto = z.object({
	titulo: textoOpcional(200),
	contenido: rico(8000),
})

export const bloqueTextoImagen = z.object({
	titulo: textoOpcional(200),
	contenido: rico(4000),
	imagen_id: imagenId,
	imagen_url: imagenUrl,
	/** De qué lado va la imagen respecto al texto */
	posicion_imagen: z.enum(["izquierda", "derecha"]).optional().default("derecha"),
})

export const bloqueEstadisticas = z.object({
	titulo: textoOpcional(200),
	descripcion: rico(400),
	cifras: z
		.array(
			z.object({
				valor: texto(30),
				etiqueta: texto(160),
				/** Nombre de un icono de lucide-react; opcional. */
				icono: textoOpcional(40),
			}),
		)
		.min(1, "Debe incluir al menos una cifra")
		.max(8, "No más de 8 cifras"),
})

export const bloqueTimeline = z.object({
	titulo: textoOpcional(200),
	descripcion: rico(800),
	pasos: z
		.array(
			z.object({
				titulo: texto(120),
				texto: rico(600),
				icono: textoOpcional(40),
			}),
		)
		.min(1)
		.max(10),
})

export const bloqueTarjetas = z.object({
	titulo: textoOpcional(200),
	descripcion: rico(800),
	tarjetas: z
		.array(
			z.object({
				titulo: texto(120),
				texto: rico(600),
				icono: textoOpcional(40),
				imagen_id: imagenId,
			}),
		)
		.min(1)
		.max(12),
})

export const bloqueTestimonios = z.object({
	titulo: textoOpcional(200),
	testimonios: z
		.array(
			z.object({
				cita: rico(1200),
				autor: texto(120),
				rol: textoOpcional(120),
				imagen_id: imagenId,
			}),
		)
		.min(1)
		.max(12),
})

export const bloqueFaq = z.object({
	titulo: textoOpcional(200),
	preguntas: z
		.array(
			z.object({
				pregunta: texto(300),
				respuesta: rico(3000),
			}),
		)
		.min(1)
		.max(30),
})

export const bloqueCta = z.object({
	titulo: texto(200),
	texto: rico(600),
	cta_texto: texto(60),
	cta_url: url(),
	/** Foto de fondo opcional; sin ella el bloque cae en la tarjeta de color sólido. */
	imagen_url: imagenUrl,
	/** Línea pequeña bajo el botón. */
	nota: textoOpcional(200),
})

/** Una frase a toda página, con un pie opcional. El respiro entre el hero y el cuerpo. */
export const bloqueManifiesto = z.object({
	texto: texto(300),
	pie: rico(400),
})

/** Sección con una entrada y varios apartados con subtítulo (landing narrativa). */
export const bloqueTextoApartados = z.object({
	titulo: texto(200),
	entrada: rico(800),
	apartados: z
		.array(z.object({ subtitulo: texto(160), texto: rico(1200) }))
		.min(1, "Debe incluir al menos un apartado")
		.max(8, "No más de 8 apartados"),
})

/** Lista de puntos con una marca, p. ej. los requisitos para registrarse. */
export const bloqueLista = z.object({
	titulo: texto(200),
	descripcion: rico(400),
	puntos: z
		.array(z.object({ texto: rico(300) }))
		.min(1, "Debe incluir al menos un punto")
		.max(12, "No más de 12 puntos"),
	nota: textoOpcional(300),
})

/** Momento previo al cierre: un título grande y una frase. */
export const bloqueCierre = z.object({
	titulo: texto(200),
	texto: rico(600),
})

export const bloqueGaleria = z.object({
	titulo: textoOpcional(200),
	imagenes: z
		.array(z.object({ imagen_id: z.number().int().positive(), pie: textoOpcional(200) }))
		.min(1)
		.max(24),
})

/**
 * Bloque de HTML libre.
 *
 * Es el vector de XSS más directo del CMS. Su contenido se sanitiza igual y su
 * uso queda restringido al rol `admin` en la capa de rutas.
 */
export const bloqueHtml = z.object({
	html: z.string().transform(sanitizarHtmlAvanzado).pipe(z.string().max(20000)),
})

/**
 * Todos los tipos admiten los campos de navegación, así que se añaden en un
 * único punto en vez de repetirlos en cada esquema: al agregar un tipo nuevo
 * no hay que acordarse de incluirlos.
 */
export const ESQUEMAS_BLOQUE = {
	hero: bloqueHero.extend(NAVEGACION),
	texto: bloqueTexto.extend(NAVEGACION),
	texto_imagen: bloqueTextoImagen.extend(NAVEGACION),
	estadisticas: bloqueEstadisticas.extend(NAVEGACION),
	timeline: bloqueTimeline.extend(NAVEGACION),
	tarjetas: bloqueTarjetas.extend(NAVEGACION),
	testimonios: bloqueTestimonios.extend(NAVEGACION),
	faq: bloqueFaq.extend(NAVEGACION),
	cta: bloqueCta.extend(NAVEGACION),
	galeria: bloqueGaleria.extend(NAVEGACION),
	html: bloqueHtml.extend(NAVEGACION),
	manifiesto: bloqueManifiesto.extend(NAVEGACION),
	texto_apartados: bloqueTextoApartados.extend(NAVEGACION),
	lista: bloqueLista.extend(NAVEGACION),
	cierre: bloqueCierre.extend(NAVEGACION),
} as const

export type TipoBloque = keyof typeof ESQUEMAS_BLOQUE

export const TIPOS_BLOQUE = Object.keys(ESQUEMAS_BLOQUE) as TipoBloque[]

/** Tipos que solo puede usar el rol `admin`. */
export const TIPOS_RESTRINGIDOS: TipoBloque[] = ["html"]

export interface ErrorValidacionBloque {
	campo: string
	mensaje: string
}

/**
 * Valida y **sanitiza** el contenido de un bloque.
 *
 * Devuelve el contenido ya limpio, listo para guardar. No lanza: quien llama
 * decide cómo reportar los errores.
 */
export function validarContenido(
	tipo: string,
	contenido: unknown,
): { valido: true; contenido: unknown } | { valido: false; errores: ErrorValidacionBloque[] } {
	const esquema = ESQUEMAS_BLOQUE[tipo as TipoBloque]
	if (!esquema) {
		return {
			valido: false,
			errores: [
				{
					campo: "tipo",
					mensaje: `Tipo de bloque no admitido: "${tipo}". Válidos: ${TIPOS_BLOQUE.join(", ")}`,
				},
			],
		}
	}

	const resultado = esquema.safeParse(contenido ?? {})
	if (resultado.success) return { valido: true, contenido: resultado.data }

	return {
		valido: false,
		errores: resultado.error.issues.map((issue) => ({
			campo: issue.path.join(".") || "contenido",
			mensaje: issue.message,
		})),
	}
}
