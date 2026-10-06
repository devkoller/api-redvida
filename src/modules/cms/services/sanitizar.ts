import sanitizeHtml from "sanitize-html"

/**
 * Sanitización de contenido del CMS.
 *
 * **Se sanitiza al GUARDAR, no al renderizar.** La diferencia importa: si solo
 * se limpiara al servir, el HTML peligroso quedaría almacenado en la base y
 * cualquier consumidor futuro —una exportación, un correo, otra aplicación que
 * lea la misma tabla— lo recibiría intacto. Guardar limpio significa que el
 * dato es seguro en reposo, no solo en un camino de salida.
 *
 * El CMS amplía la superficie de ataque de forma significativa: contenido
 * escrito por humanos que termina renderizado en una página pública.
 */

/**
 * Texto plano: se elimina **todo** el marcado.
 *
 * Se usa en títulos, etiquetas y campos cortos. Ahí un `<b>` no aporta nada y
 * abrir la puerta al marcado solo agrega superficie.
 */
export function sanitizarTexto(valor: unknown): string {
	return sanitizeHtml(String(valor ?? ""), {
		allowedTags: [],
		allowedAttributes: {},
		// Sin esto, `&amp;` capturado por el editor se volvería `&amp;amp;`
		// en cada guardado sucesivo.
		disallowedTagsMode: "discard",
	}).trim()
}

/**
 * Texto enriquecido: lista blanca corta de etiquetas de formato.
 *
 * Sin `<script>`, sin `<style>`, sin `<iframe>`, sin atributos de evento. Los
 * enlaces se fuerzan a `http`, `https` y `mailto`, y salen con
 * `rel="noopener noreferrer"`: un enlace del CMS a un sitio externo no debe
 * poder manipular la pestaña de origen.
 */
export function sanitizarRico(valor: unknown): string {
	return sanitizeHtml(String(valor ?? ""), {
		allowedTags: ["p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "a", "h3", "h4"],
		allowedAttributes: { a: ["href", "title"] },
		allowedSchemes: ["http", "https", "mailto"],
		transformTags: {
			a: (nombreEtiqueta, atributos) => ({
				tagName: nombreEtiqueta,
				attribs: { ...atributos, rel: "noopener noreferrer", target: "_blank" },
			}),
		},
		disallowedTagsMode: "discard",
	}).trim()
}

/**
 * Documento legal (aviso de privacidad): como el texto enriquecido, más los
 * encabezados de sección, la cita en bloque y la línea separadora que un
 * documento largo necesita. Mismas reglas de enlaces y de esquemas.
 */
export function sanitizarDocumento(valor: unknown): string {
	return sanitizeHtml(String(valor ?? ""), {
		allowedTags: [
			"p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "a",
			"h2", "h3", "h4", "blockquote", "hr",
		],
		allowedAttributes: { a: ["href", "title"] },
		allowedSchemes: ["http", "https", "mailto"],
		transformTags: {
			a: (nombreEtiqueta, atributos) => ({
				tagName: nombreEtiqueta,
				attribs: { ...atributos, rel: "noopener noreferrer", target: "_blank" },
			}),
		},
		disallowedTagsMode: "discard",
	}).trim()
}

/**
 * Bloque de tipo `html` — el más permisivo, y por eso **restringido al rol
 * `admin`** en la capa de rutas.
 *
 * Aun para un administrador se eliminan `<script>`, `<style>`, `<iframe>`,
 * `<object>` y todos los atributos `on*`. Un administrador puede equivocarse o
 * pegar contenido de un tercero; la lista blanca no es desconfianza hacia él,
 * es que el rol no cambia lo que un `onerror=` le hace a quien visita el sitio.
 */
export function sanitizarHtmlAvanzado(valor: unknown): string {
	return sanitizeHtml(String(valor ?? ""), {
		allowedTags: [
			...sanitizeHtml.defaults.allowedTags.filter(
				(etiqueta) => !["script", "style", "iframe", "object", "embed", "form"].includes(etiqueta),
			),
			"img",
			"figure",
			"figcaption",
		],
		allowedAttributes: {
			"*": ["class", "id", "title"],
			a: ["href", "name", "target", "rel"],
			img: ["src", "alt", "width", "height", "loading"],
		},
		allowedSchemes: ["http", "https", "mailto"],
		allowedSchemesByTag: { img: ["http", "https", "data"] },
		// `allowedAttributes` ya excluye los `on*`, pero declararlo explícito
		// deja constancia de la intención en el diff.
		disallowedTagsMode: "discard",
	}).trim()
}

/** URL segura para un CTA o un elemento de menú. */
export function sanitizarUrl(valor: unknown): string {
	const texto = String(valor ?? "").trim()
	if (texto.length === 0) return ""

	// Rutas internas.
	if (texto.startsWith("/") || texto.startsWith("#")) return sanitizarTexto(texto)

	try {
		const url = new URL(texto)
		// `javascript:` y `data:` en un href son ejecución de código.
		if (!["http:", "https:", "mailto:"].includes(url.protocol)) return ""
		return url.toString()
	} catch {
		return ""
	}
}
