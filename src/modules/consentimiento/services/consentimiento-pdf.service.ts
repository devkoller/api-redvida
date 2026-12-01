import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib"

/**
 * PDF del **consentimiento informado firmado**.
 *
 * No es el comprobante de cita (`constancia-pdf.service.ts`), que es lo que la
 * persona lleva a su cita. Este documento reproduce el texto exacto que aceptó
 * —la versión archivada cuyo hash coincide con el que quedó en
 * `rv_consentimiento`—, sus datos, su firma autógrafa digital y la evidencia de
 * la aceptación (fecha, IP, navegador).
 *
 * Se genera bajo demanda y **no se guarda**: la evidencia es el registro
 * inmutable, y este PDF es una representación de él que se puede rehacer
 * cuantas veces haga falta con el mismo contenido.
 */

const ROJO = rgb(0.482, 0.051, 0.118) // #7B0D1E
const GRIS = rgb(0.42, 0.42, 0.45)
const GRIS_CLARO = rgb(0.85, 0.85, 0.87)
const NEGRO = rgb(0.09, 0.09, 0.11)
const FONDO = rgb(0.96, 0.96, 0.97)
const BLANCO = rgb(1, 1, 1)

const ANCHO_PAGINA = 595.28 // A4 en puntos
const ALTO_PAGINA = 841.89
const MARGEN = 56
const MARGEN_SUPERIOR = 64
const MARGEN_INFERIOR = 72
const ANCHO_UTIL = ANCHO_PAGINA - MARGEN * 2

// ---------------------------------------------------------------- Contenido

export interface Tramo {
	texto: string
	negrita: boolean
}

export type Bloque =
	| { tipo: "h1" | "h2" | "h3" | "p" | "cita"; tramos: Tramo[] }
	| { tipo: "li"; tramos: Tramo[]; marcador: string; nivel: number }
	| { tipo: "hr" }

/** `**negrita**` dentro de una línea de Markdown; el resto queda como texto. */
function tramosMarkdown(linea: string): Tramo[] {
	const limpio = linea
		.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, texto: string, url: string) => (texto === url ? texto : `${texto} (${url})`))
		.replace(/`([^`]+)`/g, "$1")
	const tramos: Tramo[] = []
	const patron = /(\*\*|__)(.+?)\1/g
	let ultimo = 0
	for (const coincidencia of limpio.matchAll(patron)) {
		const inicio = coincidencia.index ?? 0
		if (inicio > ultimo) tramos.push({ texto: limpio.slice(ultimo, inicio), negrita: false })
		tramos.push({ texto: coincidencia[2], negrita: true })
		ultimo = inicio + coincidencia[0].length
	}
	if (ultimo < limpio.length) tramos.push({ texto: limpio.slice(ultimo), negrita: false })
	// Cursivas: el PDF no las distingue; se quitan los marcadores.
	return tramos.map((t) => ({ ...t, texto: t.texto.replace(/(^|[\s(])[*_]([^*_]+)[*_](?=[\s.,;:)]|$)/g, "$1$2") }))
}

function desdeMarkdown(contenido: string): Bloque[] {
	const bloques: Bloque[] = []
	let parrafo: string[] = []
	let cita: string[] = []
	// El texto de un elemento de lista se acumula crudo y se interpreta al
	// final: una negrita puede abrir en un renglón y cerrar en el siguiente.
	let ultimoLi: { bloque: Extract<Bloque, { tipo: "li" }>; crudo: string } | null = null
	const pendientes: { bloque: Extract<Bloque, { tipo: "li" }>; crudo: string }[] = []

	const cerrar = () => {
		if (parrafo.length) bloques.push({ tipo: "p", tramos: tramosMarkdown(parrafo.join(" ")) })
		if (cita.length) bloques.push({ tipo: "cita", tramos: tramosMarkdown(cita.join(" ")) })
		parrafo = []
		cita = []
	}

	for (const crudo of contenido.replace(/\r\n?/g, "\n").split("\n")) {
		const linea = crudo.trimEnd()
		if (!linea.trim()) {
			cerrar()
			ultimoLi = null
			continue
		}

		const encabezado = /^(#{1,6})\s+(.*)$/.exec(linea)
		const vineta = /^(\s*)[-*+]\s+(.*)$/.exec(linea)
		const numero = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(linea)
		const citaLinea = /^\s*>\s?(.*)$/.exec(linea)

		if (encabezado) {
			cerrar()
			ultimoLi = null
			const nivel = encabezado[1].length
			bloques.push({ tipo: nivel === 1 ? "h1" : nivel === 2 ? "h2" : "h3", tramos: tramosMarkdown(encabezado[2]) })
		} else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(linea)) {
			cerrar()
			ultimoLi = null
			bloques.push({ tipo: "hr" })
		} else if (citaLinea) {
			if (parrafo.length) cerrar()
			ultimoLi = null
			if (citaLinea[1].trim()) cita.push(citaLinea[1].trim())
		} else if (vineta || numero) {
			cerrar()
			const sangria = (vineta?.[1] ?? numero?.[1] ?? "").length
			ultimoLi = {
				bloque: {
					tipo: "li",
					marcador: numero ? `${numero[2]}.` : "•",
					nivel: Math.min(2, Math.floor(sangria / 2)),
					tramos: [],
				},
				crudo: (vineta?.[2] ?? numero?.[3] ?? "").trim(),
			}
			pendientes.push(ultimoLi)
			bloques.push(ultimoLi.bloque)
		} else if (ultimoLi && /^\s/.test(crudo)) {
			// Continuación de un elemento de lista partido en varias líneas.
			ultimoLi.crudo += ` ${linea.trim()}`
		} else {
			if (cita.length) cerrar()
			ultimoLi = null
			parrafo.push(linea.trim())
		}
	}
	cerrar()
	for (const { bloque, crudo } of pendientes) bloque.tramos = tramosMarkdown(crudo)
	return bloques
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

const decodificar = (texto: string) =>
	texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entera, cuerpo: string) => {
		if (cuerpo[0] === "#") {
			const codigo = cuerpo[1] === "x" || cuerpo[1] === "X" ? parseInt(cuerpo.slice(2), 16) : parseInt(cuerpo.slice(1), 10)
			return Number.isFinite(codigo) ? String.fromCodePoint(codigo) : entera
		}
		return ENTIDADES[cuerpo.toLowerCase()] ?? entera
	})

/**
 * HTML ya sanitizado por `sanitizarDocumento` (p, h2-h4, ul/ol/li, strong/b,
 * em/i/u, a, br, blockquote, hr). Con ese conjunto cerrado basta un tokenizador
 * de etiquetas; no hace falta un parser completo.
 */
function desdeHtml(contenido: string): Bloque[] {
	const bloques: Bloque[] = []
	const listas: { ordenada: boolean; n: number }[] = []
	type Abierto = { tipo: Bloque["tipo"]; tramos: Tramo[]; marcador?: string; nivel?: number; dueno: string }
	let actual: Abierto | null = null
	// Las funciones de abajo reasignan `actual`; TypeScript no lo ve y lo
	// estrecharía a `null` en el ciclo.
	const abierto = (): Abierto | null => actual
	let negrita = 0
	let enlace: { href: string; texto: string } | null = null
	let enCita = false

	const abrir = (tipo: Bloque["tipo"], dueno: string, extra: { marcador?: string; nivel?: number } = {}) => {
		if (actual) cerrar()
		actual = { tipo, tramos: [], dueno, ...extra }
	}
	const cerrar = () => {
		if (!actual) return
		const tramos = actual.tramos.filter((t) => t.texto.length > 0)
		if (tramos.some((t) => t.texto.trim())) {
			if (actual.tipo === "li") bloques.push({ tipo: "li", tramos, marcador: actual.marcador ?? "•", nivel: actual.nivel ?? 0 })
			else if (actual.tipo !== "hr") bloques.push({ tipo: actual.tipo, tramos })
		}
		actual = null
	}
	const agregar = (texto: string) => {
		if (!texto) return
		if (!actual) {
			if (!texto.trim()) return
			abrir(enCita ? "cita" : "p", "#texto")
		}
		actual!.tramos.push({ texto, negrita: negrita > 0 })
	}

	for (const token of contenido.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
		if (token[4] !== undefined) {
			const texto = decodificar(token[4]).replace(/\s+/g, " ")
			if (enlace) enlace.texto += texto
			agregar(texto)
			continue
		}
		const cierre = token[1] === "/"
		const etiqueta = token[2].toLowerCase()
		const atributos = token[3] ?? ""

		switch (etiqueta) {
			case "p":
				if (!cierre && !abierto()) abrir(enCita ? "cita" : "p", "p")
				else if (cierre && abierto()?.dueno === "p") cerrar()
				break
			case "h1":
			case "h2":
			case "h3":
			case "h4":
				if (!cierre) abrir(etiqueta === "h1" ? "h1" : etiqueta === "h2" ? "h2" : "h3", etiqueta)
				else cerrar()
				break
			case "blockquote":
				cerrar()
				enCita = !cierre
				break
			case "ul":
			case "ol":
				cerrar()
				if (!cierre) listas.push({ ordenada: etiqueta === "ol", n: 0 })
				else listas.pop()
				break
			case "li":
				if (!cierre) {
					const lista = listas.at(-1)
					if (lista) lista.n += 1
					abrir("li", "li", {
						marcador: lista?.ordenada ? `${lista.n}.` : "•",
						nivel: Math.min(2, Math.max(0, listas.length - 1)),
					})
				} else cerrar()
				break
			case "strong":
			case "b":
				negrita = Math.max(0, negrita + (cierre ? -1 : 1))
				break
			case "br":
				agregar("\n")
				break
			case "hr":
				cerrar()
				bloques.push({ tipo: "hr" })
				break
			case "a":
				if (!cierre) {
					const href = /href\s*=\s*"([^"]*)"/i.exec(atributos)?.[1] ?? /href\s*=\s*'([^']*)'/i.exec(atributos)?.[1]
					enlace = href ? { href: decodificar(href), texto: "" } : null
				} else if (enlace) {
					const href = enlace.href.replace(/^mailto:/, "")
					if (enlace.texto.trim() !== href) agregar(` (${href})`)
					enlace = null
				}
				break
			default:
				break
		}
	}
	cerrar()
	return bloques
}

/** El texto del consentimiento llega como Markdown (semilla) o HTML (panel). */
export function documentoABloques(contenido: string): Bloque[] {
	return contenido.trimStart().startsWith("<") ? desdeHtml(contenido) : desdeMarkdown(contenido)
}

// ---------------------------------------------------------------- Maquetado

interface Fuentes {
	normal: PDFFont
	negrita: PDFFont
	mono: PDFFont
}

/**
 * Helvetica estándar codifica WinAnsi: acentos, ñ, comillas tipográficas y
 * viñetas sí; emojis y otros símbolos no. Se reemplaza lo conocido y se
 * descarta lo demás para que `drawText` nunca lance.
 */
function crearSanitizador(fuente: PDFFont) {
	const soportados = new Set(fuente.getCharacterSet())
	return (texto: string) =>
		Array.from(
			texto
				.replace(/[‐-‒]/g, "-")
				.replace(/→/g, "->")
				.replace(/≤/g, "<=")
				.replace(/≥/g, ">=")
				.replace(/[   ]/g, " "),
		)
			.filter((c) => c === "\n" || soportados.has(c.codePointAt(0)!))
			.join("")
}

interface Palabra {
	texto: string
	fuente: PDFFont
	/** Hay un espacio antes de esta palabra */
	espacio: boolean
	salto?: boolean
}

class Maquetador {
	pagina!: PDFPage
	y = 0
	readonly paginas: PDFPage[] = []
	readonly limpiar: (texto: string) => string

	constructor(
		private readonly pdf: PDFDocument,
		readonly fuentes: Fuentes,
		private readonly encabezadoContinuo: string,
	) {
		this.limpiar = crearSanitizador(fuentes.normal)
	}

	nuevaPagina(primera = false) {
		this.pagina = this.pdf.addPage([ANCHO_PAGINA, ALTO_PAGINA])
		this.paginas.push(this.pagina)
		this.y = ALTO_PAGINA - MARGEN_SUPERIOR
		if (!primera) {
			this.texto(this.encabezadoContinuo, MARGEN, ALTO_PAGINA - 36, { size: 8, color: GRIS })
			this.pagina.drawLine({
				start: { x: MARGEN, y: ALTO_PAGINA - 44 },
				end: { x: MARGEN + ANCHO_UTIL, y: ALTO_PAGINA - 44 },
				thickness: 0.5,
				color: GRIS_CLARO,
			})
		}
	}

	/** Salta de página si lo que sigue no cabe. */
	asegurar(alto: number) {
		if (this.y - alto < MARGEN_INFERIOR) this.nuevaPagina()
	}

	texto(
		valor: string,
		x: number,
		y: number,
		opciones: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {},
	) {
		const limpio = this.limpiar(valor).replace(/\n/g, " ")
		if (!limpio) return
		this.pagina.drawText(limpio, {
			x,
			y,
			size: opciones.size ?? 10,
			font: opciones.font ?? this.fuentes.normal,
			color: opciones.color ?? NEGRO,
		})
	}

	/** Parte las palabras en renglones que caben en `ancho`. */
	private renglones(tramos: Tramo[], size: number, ancho: number, fuenteBase: PDFFont, fuenteNegrita: PDFFont) {
		const palabras: Palabra[] = []
		let pendienteEspacio = false
		for (const tramo of tramos) {
			const fuente = tramo.negrita ? fuenteNegrita : fuenteBase
			const partes = this.limpiar(tramo.texto).split(/(\n| +)/)
			for (const parte of partes) {
				if (parte === "") continue
				if (parte === "\n") {
					palabras.push({ texto: "", fuente, espacio: false, salto: true })
					pendienteEspacio = false
				} else if (/^ +$/.test(parte)) {
					pendienteEspacio = true
				} else {
					palabras.push({ texto: parte, fuente, espacio: pendienteEspacio })
					pendienteEspacio = false
				}
			}
		}

		const lineas: { texto: string; fuente: PDFFont; x: number }[][] = []
		let linea: { texto: string; fuente: PDFFont; x: number }[] = []
		let x = 0
		const empujar = () => {
			lineas.push(linea)
			linea = []
			x = 0
		}

		for (const palabra of palabras) {
			if (palabra.salto) {
				empujar()
				continue
			}
			const anchoEspacio = palabra.espacio && linea.length ? palabra.fuente.widthOfTextAtSize(" ", size) : 0
			let anchoPalabra = palabra.fuente.widthOfTextAtSize(palabra.texto, size)

			if (linea.length && x + anchoEspacio + anchoPalabra > ancho) empujar()

			let resto = palabra.texto
			// Una sola "palabra" más ancha que el renglón (un hash, un user agent):
			// se corta por caracteres.
			while (anchoPalabra > ancho) {
				let corte = resto.length
				while (corte > 1 && palabra.fuente.widthOfTextAtSize(resto.slice(0, corte), size) > ancho - x) corte -= 1
				linea.push({ texto: resto.slice(0, corte), fuente: palabra.fuente, x })
				empujar()
				resto = resto.slice(corte)
				anchoPalabra = palabra.fuente.widthOfTextAtSize(resto, size)
			}

			const separacion = linea.length && palabra.espacio ? palabra.fuente.widthOfTextAtSize(" ", size) : 0
			linea.push({ texto: resto, fuente: palabra.fuente, x: x + separacion })
			x += separacion + anchoPalabra
		}
		if (linea.length) lineas.push(linea)
		return lineas
	}

	/** Escribe un párrafo con salto de renglón y de página. */
	parrafo(
		tramos: Tramo[],
		opciones: {
			size?: number
			x?: number
			ancho?: number
			color?: ReturnType<typeof rgb>
			interlinea?: number
			fuente?: PDFFont
			fuenteNegrita?: PDFFont
			/** Dibuja algo en el primer renglón (viñeta, número) */
			alPrimerRenglon?: (y: number) => void
		} = {},
	) {
		const size = opciones.size ?? 10
		const x = opciones.x ?? MARGEN
		const ancho = opciones.ancho ?? ANCHO_UTIL - (x - MARGEN)
		const interlinea = opciones.interlinea ?? size * 1.45
		const lineas = this.renglones(
			tramos,
			size,
			ancho,
			opciones.fuente ?? this.fuentes.normal,
			opciones.fuenteNegrita ?? this.fuentes.negrita,
		)
		lineas.forEach((linea, indice) => {
			this.asegurar(interlinea)
			const base = this.y - size
			if (indice === 0) opciones.alPrimerRenglon?.(base)
			for (const segmento of linea) {
				this.pagina.drawText(segmento.texto, {
					x: x + segmento.x,
					y: base,
					size,
					font: segmento.fuente,
					color: opciones.color ?? NEGRO,
				})
			}
			this.y -= interlinea
		})
	}

	separador(espacioAntes = 6, espacioDespues = 12) {
		this.y -= espacioAntes
		this.pagina.drawLine({
			start: { x: MARGEN, y: this.y },
			end: { x: MARGEN + ANCHO_UTIL, y: this.y },
			thickness: 0.6,
			color: GRIS_CLARO,
		})
		this.y -= espacioDespues
	}

	tituloSeccion(titulo: string) {
		this.asegurar(48)
		this.y -= 6
		this.texto(titulo, MARGEN, this.y - 12, { size: 12, font: this.fuentes.negrita, color: ROJO })
		this.y -= 20
		this.separador(0, 14)
	}

	bloques(bloques: Bloque[]) {
		const { normal, negrita } = this.fuentes
		for (const bloque of bloques) {
			switch (bloque.tipo) {
				case "h1":
					this.asegurar(50)
					this.y -= 4
					this.parrafo(bloque.tramos, { size: 13, fuente: negrita, interlinea: 18 })
					this.y -= 8
					break
				case "h2":
					this.asegurar(44)
					this.y -= 10
					this.parrafo(bloque.tramos, { size: 11.5, fuente: negrita, color: ROJO, interlinea: 16 })
					this.y -= 4
					break
				case "h3":
					this.asegurar(40)
					this.y -= 6
					this.parrafo(bloque.tramos, { size: 10.5, fuente: negrita, interlinea: 15 })
					this.y -= 2
					break
				case "p":
					this.parrafo(bloque.tramos, { size: 10, fuente: normal })
					this.y -= 6
					break
				case "cita": {
					const inicio = { pagina: this.pagina, y: this.y }
					this.y -= 4
					this.parrafo(bloque.tramos, { size: 9.5, x: MARGEN + 14, color: rgb(0.3, 0.3, 0.33) })
					this.y -= 2
					// La barra lateral solo si la cita no cambió de página.
					if (inicio.pagina === this.pagina) {
						this.pagina.drawRectangle({
							x: MARGEN,
							y: this.y,
							width: 2.5,
							height: inicio.y - this.y,
							color: rgb(0.85, 0.6, 0.2),
						})
					}
					this.y -= 8
					break
				}
				case "li": {
					const sangria = 16 + bloque.nivel * 16
					this.parrafo(bloque.tramos, {
						size: 10,
						x: MARGEN + sangria,
						interlinea: 14,
						alPrimerRenglon: (y) =>
							this.texto(bloque.marcador, MARGEN + sangria - (bloque.marcador === "•" ? 10 : 16), y, { size: 10 }),
					})
					this.y -= 3
					break
				}
				case "hr":
					this.asegurar(20)
					this.separador(4, 12)
					break
			}
		}
	}

	piePaginas(izquierda: string) {
		const total = this.paginas.length
		this.paginas.forEach((pagina, indice) => {
			pagina.drawLine({
				start: { x: MARGEN, y: 48 },
				end: { x: MARGEN + ANCHO_UTIL, y: 48 },
				thickness: 0.5,
				color: GRIS_CLARO,
			})
			const etiqueta = `Página ${indice + 1} de ${total}`
			pagina.drawText(this.limpiar(izquierda), { x: MARGEN, y: 34, size: 7.5, font: this.fuentes.normal, color: GRIS })
			pagina.drawText(etiqueta, {
				x: MARGEN + ANCHO_UTIL - this.fuentes.normal.widthOfTextAtSize(etiqueta, 7.5),
				y: 34,
				size: 7.5,
				font: this.fuentes.normal,
				color: GRIS,
			})
		})
	}
}

// ---------------------------------------------------------------- Documento

export interface DatosPdfConsentimiento {
	donador: {
		nombre: string
		apellidoPat: string
		apellidoMat?: string | null
		curp: string
		email: string
		codigoRegistro: string
		fechaNacimiento?: string | null
	}
	documento: { version: string; contenido: string; hash: string }
	consentimiento: {
		id: string
		fechaAceptacion: Date
		ip?: string | null
		userAgent?: string | null
	}
	/** PNG de la firma; `null` si la persona no dibujó firma o el archivo no está. */
	firmaPng?: Uint8Array | null
	/** La firma se registró pero su archivo no se encontró en disco. */
	firmaFaltante?: boolean
	generadoEl?: Date
}

const fechaHora = (fecha: Date): string =>
	new Intl.DateTimeFormat("es-MX", {
		dateStyle: "long",
		timeStyle: "medium",
		timeZone: "America/Mexico_City",
	}).format(fecha)

const fechaCorta = (fecha: string): string => {
	const [anio, mes, dia] = fecha.slice(0, 10).split("-").map(Number)
	if (!anio || !mes || !dia) return fecha
	return new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" }).format(
		new Date(Date.UTC(anio, mes - 1, dia, 12)),
	)
}

export async function generarPdfConsentimiento(datos: DatosPdfConsentimiento): Promise<Uint8Array> {
	const pdf = await PDFDocument.create()
	const fuentes: Fuentes = {
		normal: await pdf.embedFont(StandardFonts.Helvetica),
		negrita: await pdf.embedFont(StandardFonts.HelveticaBold),
		mono: await pdf.embedFont(StandardFonts.Courier),
	}

	const { donador, documento, consentimiento } = datos
	const nombreCompleto = [donador.nombre, donador.apellidoPat, donador.apellidoMat].filter(Boolean).join(" ")

	pdf.setTitle(`Consentimiento informado ${documento.version} - ${donador.codigoRegistro}`)
	pdf.setAuthor("RedVida")
	pdf.setSubject("Consentimiento informado firmado")
	pdf.setCreationDate(datos.generadoEl ?? new Date())

	const m = new Maquetador(pdf, fuentes, `Consentimiento informado ${documento.version} · ${donador.codigoRegistro}`)
	m.nuevaPagina(true)

	// --- Encabezado ---------------------------------------------------------
	const altoBanda = 86
	m.pagina.drawRectangle({ x: 0, y: ALTO_PAGINA - altoBanda, width: ANCHO_PAGINA, height: altoBanda, color: ROJO })
	m.texto("RedVida", MARGEN, ALTO_PAGINA - 42, { size: 22, font: fuentes.negrita, color: BLANCO })
	m.texto("Consentimiento informado firmado", MARGEN, ALTO_PAGINA - 64, { size: 11, color: rgb(0.95, 0.9, 0.91) })
	const etiquetaVersion = `Versión ${documento.version}`
	m.texto(
		etiquetaVersion,
		MARGEN + ANCHO_UTIL - fuentes.negrita.widthOfTextAtSize(etiquetaVersion, 11),
		ALTO_PAGINA - 42,
		{ size: 11, font: fuentes.negrita, color: BLANCO },
	)
	m.y = ALTO_PAGINA - altoBanda - 28

	// --- Datos del firmante ---------------------------------------------------
	const filas: [string, string][] = [
		["Nombre", nombreCompleto],
		["CURP", donador.curp],
		...(donador.fechaNacimiento ? [["Fecha de nacimiento", fechaCorta(donador.fechaNacimiento)] as [string, string]] : []),
		["Correo electrónico", donador.email],
		["Código de registro", donador.codigoRegistro],
		["Fecha de aceptación", fechaHora(consentimiento.fechaAceptacion)],
	]
	const altoTarjeta = 22 + filas.length * 17
	m.pagina.drawRectangle({
		x: MARGEN,
		y: m.y - altoTarjeta,
		width: ANCHO_UTIL,
		height: altoTarjeta,
		color: FONDO,
		borderColor: GRIS_CLARO,
		borderWidth: 0.8,
	})
	let yFila = m.y - 22
	for (const [etiqueta, valor] of filas) {
		m.texto(`${etiqueta}:`, MARGEN + 16, yFila, { size: 9, font: fuentes.negrita, color: GRIS })
		m.texto(valor, MARGEN + 140, yFila, { size: 10 })
		yFila -= 17
	}
	m.y -= altoTarjeta + 22

	// --- Texto aceptado -----------------------------------------------------
	m.tituloSeccion("Texto del consentimiento aceptado")
	m.bloques(documentoABloques(documento.contenido))

	// --- Firma y evidencia --------------------------------------------------
	m.tituloSeccion("Firma y evidencia de la aceptación")

	if (datos.firmaPng) {
		let dibujada = false
		try {
			const imagen = await pdf.embedPng(datos.firmaPng)
			const escala = Math.min(240 / imagen.width, 90 / imagen.height, 1)
			const ancho = imagen.width * escala
			const alto = imagen.height * escala
			m.asegurar(alto + 50)
			m.pagina.drawImage(imagen, { x: MARGEN, y: m.y - alto, width: ancho, height: alto })
			m.y -= alto + 4
			dibujada = true
		} catch {
			// Una firma corrupta no impide emitir el documento; se indica abajo.
		}
		if (!dibujada) {
			m.asegurar(30)
			m.parrafo([{ texto: "El archivo de la firma está dañado y no pudo reproducirse.", negrita: false }], {
				size: 9,
				color: GRIS,
			})
		}
	} else {
		m.asegurar(60)
		m.y -= 30
	}

	m.pagina.drawLine({ start: { x: MARGEN, y: m.y }, end: { x: MARGEN + 260, y: m.y }, thickness: 0.7, color: GRIS })
	m.y -= 13
	m.texto(nombreCompleto, MARGEN, m.y, { size: 10, font: fuentes.negrita })
	m.y -= 13
	m.texto(
		datos.firmaPng
			? "Firma autógrafa digital capturada al aceptar"
			: datos.firmaFaltante
				? "La firma se registró, pero su archivo no se encontró en el almacenamiento"
				: "Sin firma dibujada: la aceptación expresa quedó registrada en el sistema",
		MARGEN,
		m.y,
		{ size: 8.5, color: GRIS },
	)
	m.y -= 24

	const evidencia: [string, string, boolean][] = [
		["Folio del consentimiento", consentimiento.id, false],
		["Versión del documento", documento.version, false],
		["Aceptado el", fechaHora(consentimiento.fechaAceptacion), false],
		["SHA-256 del texto", documento.hash, true],
		["Dirección IP", consentimiento.ip || "No registrada", false],
		["Navegador", consentimiento.userAgent || "No registrado", false],
	]
	for (const [etiqueta, valor, mono] of evidencia) {
		m.asegurar(28)
		m.texto(etiqueta, MARGEN, m.y - 9, { size: 8.5, font: fuentes.negrita, color: GRIS })
		m.parrafo([{ texto: valor, negrita: false }], {
			x: MARGEN + 130,
			size: mono ? 8.5 : 9,
			interlinea: 12,
			fuente: mono ? fuentes.mono : fuentes.normal,
		})
		m.y -= 4
	}

	m.y -= 8
	m.parrafo(
		[
			{
				texto: `Documento generado el ${fechaHora(datos.generadoEl ?? new Date())} a partir del registro inmutable del consentimiento. `,
				negrita: false,
			},
			{
				texto:
					"El hash SHA-256 del texto reproducido coincide con el que quedó registrado al momento de la aceptación.",
				negrita: false,
			},
		],
		{ size: 8, color: GRIS, interlinea: 11 },
	)

	m.piePaginas(`RedVida · Consentimiento informado ${documento.version} · ${donador.codigoRegistro}`)
	return pdf.save()
}
