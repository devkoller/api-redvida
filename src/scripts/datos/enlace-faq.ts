/**
 * Bloque que la portada muestra en lugar de las preguntas frecuentes: una
 * invitación con un solo vínculo a la página `/preguntas`, cuyo contenido es
 * el que se edita desde /admin/contenido.
 *
 * Conserva `ancla` y `nav`: el menú del encabezado sigue llevando a «Preguntas
 * frecuentes» dentro de la portada.
 */
export const ENLACE_FAQ: Record<string, unknown> = {
	titulo: "¿Tienes dudas sobre la donación?",
	texto:
		"<p>Reunimos las respuestas a las preguntas más comunes sobre el registro, la toma de muestra y la donación.</p>",
	cta_texto: "Ver preguntas frecuentes",
	cta_url: "/preguntas",
	ancla: "preguntas",
	nav: "Preguntas frecuentes",
}
