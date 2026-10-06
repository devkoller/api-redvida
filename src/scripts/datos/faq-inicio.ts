/**
 * Preguntas frecuentes de la portada.
 *
 * Fuente única del contenido inicial del bloque `faq` de la página `inicio`:
 * lo usa `separar-faq.ts` cuando no encuentra las preguntas en ningún lado. Una vez en la base de datos, el contenido se edita desde
 * /admin/contenido; este archivo solo sirve para sembrar.
 */
export const FAQ_INICIO: Record<string, unknown> = {
	titulo: "Preguntas frecuentes",
	ancla: "preguntas",
	nav: "Preguntas frecuentes",
	preguntas: [
		{
			pregunta: "¿Quién puede registrarse como donador?",
			respuesta:
				"<p>Cualquier persona de entre 18 y 35 años, con buena salud general y con la disposición de donar células progenitoras o médula ósea para cualquier paciente compatible.</p>",
		},
		{
			pregunta: "¿La donación tiene riesgos para mi salud?",
			respuesta:
				"<p>La mayoría de las donaciones se realizan por aféresis, un procedimiento ambulatorio sin cirugía ni anestesia. Un equipo médico evalúa tu salud antes de cualquier donación real, precisamente para que no represente un riesgo para ti.</p>",
		},
		{
			pregunta: "¿Cuánto tiempo toma el proceso de registro?",
			respuesta:
				"<p>Registrarte toma alrededor de tres minutos: tus datos, la verificación de tu correo y un cuestionario de salud. La toma de muestra, cuando corresponda, es un trámite aparte.</p>",
		},
		{
			pregunta: "¿La donación tiene algún costo para mí?",
			respuesta:
				"<p>No. Registrarte, la toma de muestra y la tipificación no tienen costo para ti. La Ley General de Salud prohíbe además que se pague por donar: la donación es siempre altruista.</p>",
		},
	],
}
