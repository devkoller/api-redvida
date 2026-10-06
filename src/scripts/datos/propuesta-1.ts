/**
 * Textos de la landing narrativa (`/propuesta-1`), con la forma de los bloques
 * del CMS. Generado a partir de `redvida-webapp/src/features/propuesta-1/data/guion.ts`.
 *
 * Es solo la **semilla** de `seed-propuesta.ts`. Una vez en la base de datos,
 * el contenido se edita desde /admin/contenido y este archivo deja de ser la
 * fuente: no lo edite para corregir textos del sitio.
 *
 * ⚠️ Los textos son un borrador de redacción: las cifras clínicas deben
 * revisarlas el área médica y la jurídica antes de publicar.
 */
export interface BloqueSemilla {
	tipo: string
	contenido: Record<string, unknown>
}

export const BLOQUES_PROPUESTA_1: BloqueSemilla[] = [
	{
		"tipo": "hero",
		"contenido": {
			"ancla": "hero",
			"antetitulo": "Registro público de donadores · Jalisco",
			"titulo": "Sé la coincidencia que alguien está esperando",
			"subtitulo": "<p>En algún hospital de este estado hay una persona cuya única cura es una célula que tú tienes. No hace falta que la conozcas. Hace falta que estés en la lista.</p>",
			"cta_texto": "Registrarme como donador",
			"cta_url": "/registro",
			"nota": "Gratuito · Voluntario · Puedes retirarte cuando quieras"
		}
	},
	{
		"tipo": "manifiesto",
		"contenido": {
			"ancla": "manifiesto",
			"texto": "Donar células madre no es dar algo que te falte después.",
			"pie": "<p>Tu cuerpo repone lo donado en unas semanas. La persona que lo recibe vive.</p>"
		}
	},
	{
		"tipo": "texto_apartados",
		"contenido": {
			"ancla": "que-es",
			"capitulo": "01 · Qué es RedVida",
			"titulo": "Un registro público de donadores voluntarios",
			"entrada": "<p>RedVida es el padrón estatal de personas dispuestas a donar células madre hematopoyéticas en Jalisco.</p>",
			"apartados": [
				{
					"subtitulo": "Registrarte no es donar",
					"texto": "<p>Es entrar en una lista. Si algún día tu perfil coincide con el de un paciente, el equipo clínico podrá encontrarte y preguntarte. Puedes decir que sí entonces, o no.</p>"
				},
				{
					"subtitulo": "Por qué hace falta que exista",
					"texto": "<p>Sin registro, encontrar un donador compatible depende de la familia y de la suerte. Con registro, depende de cuánta gente se apuntó antes. Es la diferencia entre esperar y buscar.</p>"
				}
			]
		}
	},
	{
		"tipo": "texto_apartados",
		"contenido": {
			"ancla": "ciencia",
			"capitulo": "02 · Qué son las células madre",
			"titulo": "La fábrica de tu sangre",
			"entrada": "<p>Las células madre hematopoyéticas viven en tu médula ósea y fabrican, todos los días, las tres cosas de las que está hecha tu sangre.</p>",
			"apartados": [
				{
					"subtitulo": "Qué producen",
					"texto": "<p>Glóbulos rojos, que llevan oxígeno. Glóbulos blancos, que te defienden. Plaquetas, que cierran las heridas. Cientos de miles de millones cada día, sin que te enteres.</p>"
				},
				{
					"subtitulo": "Qué pasa cuando esa fábrica falla",
					"texto": "<p>En una leucemia, la médula produce células defectuosas y deja de producir las sanas. La quimioterapia puede vaciarla, pero luego hay que volver a llenarla: ahí entra un donador. Sus células repueblan la médula y vuelven a fabricar sangre sana.</p>"
				},
				{
					"subtitulo": "Para qué enfermedades sirve",
					"texto": "<p>El trasplante de células progenitoras hematopoyéticas es el único tratamiento curativo disponible para leucemias agudas y crónicas, linfomas, síndromes mielodisplásicos, aplasia medular severa e inmunodeficiencias congénitas.</p>"
				}
			]
		}
	},
	{
		"tipo": "estadisticas",
		"contenido": {
			"ancla": "cifras",
			"capitulo": "03 · Por qué urge",
			"titulo": "El problema, en tres números",
			"descripcion": "<p>Ninguno de los tres se arregla con dinero. Se arreglan con gente registrada.</p>",
			"cifras": [
				{
					"valor": "30 %",
					"etiqueta": "de los pacientes encuentra un donador compatible entre sus hermanos"
				},
				{
					"valor": "70 %",
					"etiqueta": "depende de que un desconocido se haya registrado antes que él"
				},
				{
					"valor": "~2 000",
					"etiqueta": "trasplantes se estiman necesarios cada año en México"
				}
			]
		}
	},
	{
		"tipo": "texto_apartados",
		"contenido": {
			"ancla": "compatibilidad",
			"capitulo": "04 · Por qué es difícil coincidir",
			"titulo": "Diez marcadores tienen que encajar",
			"entrada": "<p>No la decide el tipo de sangre, sino el sistema HLA: los marcadores con los que tu cuerpo distingue lo propio de lo ajeno.</p>",
			"apartados": [
				{
					"subtitulo": "El sistema más variable que tenemos",
					"texto": "<p>Es la región más variable del genoma humano: se conocen decenas de miles de variantes. Heredas la mitad de cada progenitor, y esa combinación es casi una firma.</p>"
				},
				{
					"subtitulo": "Qué significa un 10/10",
					"texto": "<p>Se evalúan cinco pares de marcadores. Que los diez coincidan es el estándar entre personas no emparentadas; cada desacuerdo sube el riesgo de rechazo.</p>"
				},
				{
					"subtitulo": "Por eso hacen falta muchos",
					"texto": "<p>Coincidir entre desconocidos es improbable, y deja de serlo cuando el padrón es grande. Un registro no busca al donador perfecto: hace probable que exista.</p>"
				}
			]
		}
	},
	{
		"tipo": "timeline",
		"contenido": {
			"ancla": "recorrido",
			"capitulo": "05 · Cómo funciona",
			"titulo": "Del registro al trasplante",
			"descripcion": "<p>Cuatro pasos. Solo el segundo es presencial, y dura menos que un café.</p>",
			"pasos": [
				{
					"titulo": "Te registras en línea",
					"texto": "<p>Tus datos y tu consentimiento informado. Con tu CURP y un correo basta.</p>",
					"icono": "ClipboardCheck"
				},
				{
					"titulo": "Das una muestra",
					"texto": "<p>Un hisopo por dentro de la mejilla. Sin agujas, sin ayuno, sin análisis de sangre.</p>",
					"icono": "TestTube"
				},
				{
					"titulo": "Entras al padrón",
					"texto": "<p>El laboratorio determina tu perfil HLA y lo guarda bajo un código, separado de tu nombre.</p>",
					"icono": "Fingerprint"
				},
				{
					"titulo": "Si coincides, te buscamos",
					"texto": "<p>Puede ser en un mes, en diez años o nunca. Las tres cosas están bien.</p>",
					"icono": "HeartHandshake"
				}
			]
		}
	},
	{
		"tipo": "texto_apartados",
		"contenido": {
			"ancla": "donacion",
			"capitulo": "06 · Si algún día coincides",
			"titulo": "Cómo es donar, de verdad",
			"entrada": "<p>Casi todo lo que da miedo de donar viene de una imagen antigua: una aguja enorme en la columna. Hoy la mayoría de las donaciones no se parecen a eso.</p>",
			"apartados": [
				{
					"subtitulo": "95 % de los casos: por la vena",
					"texto": "<p>Unos días de medicamento hacen que tus células madre pasen de la médula a la sangre. Después, una máquina las separa y te devuelve el resto: como donar plaquetas. Sales caminando el mismo día.</p>"
				},
				{
					"subtitulo": "5 % de los casos: punción de médula",
					"texto": "<p>Cuando el paciente lo requiere, se extrae del hueso de la cadera con anestesia general. Es ambulatoria; las molestias duran unos días.</p>"
				},
				{
					"subtitulo": "Tu cuerpo se repone",
					"texto": "<p>Lo donado se regenera en pocas semanas. No te quedas con menos defensas ni con menos sangre de la que necesitas.</p>"
				}
			]
		}
	},
	{
		"tipo": "lista",
		"contenido": {
			"ancla": "requisitos",
			"capitulo": "07 · Quién puede registrarse",
			"titulo": "Los requisitos son pocos",
			"descripcion": "<p>Si cumples estos cuatro, ya puedes entrar al padrón hoy mismo.</p>",
			"puntos": [
				{
					"texto": "<p>Tener entre 18 y 35 años cumplidos.</p>"
				},
				{
					"texto": "<p>Gozar de buena salud general, sin enfermedades hematológicas ni oncológicas.</p>"
				},
				{
					"texto": "<p>No vivir con VIH ni con hepatitis B o C.</p>"
				},
				{
					"texto": "<p>Estar dispuesto a donar a quien lo necesite, sea quien sea.</p>"
				}
			],
			"nota": "El cuestionario de elegibilidad al final del registro confirma el resto. Toma menos de dos minutos."
		}
	},
	{
		"tipo": "tarjetas",
		"contenido": {
			"ancla": "dudas",
			"capitulo": "08 · Lo que todos preguntan",
			"titulo": "Cuatro dudas, cuatro respuestas",
			"tarjetas": [
				{
					"titulo": "¿Me va a doler?",
					"texto": "<p>Registrarte, no: es un hisopo bucal. Y si algún día donas, en 19 de cada 20 casos es por vía intravenosa, sin cirugía.</p>",
					"icono": "ShieldCheck"
				},
				{
					"titulo": "¿Cuesta algo?",
					"texto": "<p>Nada, en ninguna dirección. La Ley General de Salud prohíbe cualquier pago por donar tejidos.</p>",
					"icono": "BadgeCheck"
				},
				{
					"titulo": "¿Puedo arrepentirme?",
					"texto": "<p>En cualquier momento y sin explicar por qué. Tus datos se bloquean y sales de las búsquedas de inmediato.</p>",
					"icono": "Undo2"
				},
				{
					"titulo": "¿Voy a saber a quién ayudé?",
					"texto": "<p>Es anónima en ambos sentidos. Solo si las dos partes quieren, puede haber contacto tiempo después.</p>",
					"icono": "MailQuestion"
				}
			]
		}
	},
	{
		"tipo": "texto_apartados",
		"contenido": {
			"ancla": "privacidad",
			"capitulo": "09 · Tus datos",
			"titulo": "Tu genética y tu nombre no viven juntos",
			"entrada": "<p>Un perfil genético es un dato personal sensible. El sistema está construido para que no se pueda cruzar con tu identidad por accidente.</p>",
			"apartados": [
				{
					"subtitulo": "Un código, no un nombre",
					"texto": "<p>Al registrarte se te asigna un código opaco. Tu perfil HLA se guarda bajo él, en una tabla sin tu nombre, tu CURP ni tu domicilio.</p>"
				},
				{
					"subtitulo": "Las búsquedas devuelven códigos",
					"texto": "<p>El sistema responde con códigos. Saber quién hay detrás de uno exige un permiso específico y una justificación escrita, y queda registrado.</p>"
				},
				{
					"subtitulo": "Tus derechos siguen siendo tuyos",
					"texto": "<p>Puedes acceder a tus datos, corregirlos, cancelarlos u oponerte a su tratamiento en cualquier momento. Y revocar tu consentimiento sin dar explicaciones.</p>"
				}
			]
		}
	},
	{
		"tipo": "cierre",
		"contenido": {
			"ancla": "espera",
			"titulo": "Ahora mismo alguien está esperando",
			"texto": "<p>No sabe tu nombre. No sabe dónde vives. Solo necesita que diez marcadores de su sangre coincidan con los de la tuya.</p>"
		}
	},
	{
		"tipo": "cta",
		"contenido": {
			"ancla": "cta",
			"titulo": "Tres minutos hoy. Una vida entera para alguien más.",
			"texto": "<p>Solo necesitas tu CURP y un correo electrónico.</p>",
			"cta_texto": "Registrarme como donador",
			"cta_url": "/registro",
			"nota": "Puedes retirarte del registro cuando quieras, sin dar explicaciones."
		}
	}
]
