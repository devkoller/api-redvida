import { createHash } from "crypto"
import fs from "fs/promises"
import path from "path"
import QRCode from "qrcode"
import { PDFDocument, PDFPage, StandardFonts, rgb } from "pdf-lib"

import { environment } from "@/config/environment"

/**
 * Comprobante de cita en PDF.
 *
 * Se usa **pdf-lib** y no Playwright: levantar un navegador por cada
 * comprobante es una dependencia enorme para maquetar una sola página.
 * El consentimiento firmado (texto, hash, IP) queda como evidencia en
 * `rv_consentimiento`; este PDF es el documento que la persona lleva a su cita.
 */

const ROJO = rgb(0.482, 0.051, 0.118) // #7B0D1E
const GRIS = rgb(0.42, 0.42, 0.45)
const NEGRO = rgb(0.09, 0.09, 0.11)
const FONDO = rgb(0.96, 0.96, 0.97)

const MARGEN = 48
const ANCHO_PAGINA = 595.28 // A4 en puntos
const ALTO_PAGINA = 841.89
const ANCHO_UTIL = ANCHO_PAGINA - MARGEN * 2

export interface DatosConstancia {
	donador: {
		nombre: string
		apellidoPat: string
		apellidoMat?: string | null
		curp: string
		email: string
		codigoRegistro: string
	}
	versionDocumento: string
	fechaAceptacion: Date
	cita: { folio: string; fecha: string; hora: string } | null
	/** PNG de la firma en base64, con o sin prefijo data: */
	firmaBase64?: string | null
}

/** Helvetica usa WinAnsi (latín-1): lo que quede fuera se descarta para no lanzar. */
const sanitizar = (texto: string): string =>
	texto.replace(/[—–]/g, "-").replace(/…/g, "...").replace(/[^\x00-\xFF]/g, "")

const fechaLarga = (fecha: string): string =>
	new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeZone: "UTC" }).format(
		new Date(`${fecha}T12:00:00Z`),
	)

const fechaHora = (fecha: Date): string =>
	new Intl.DateTimeFormat("es-MX", {
		dateStyle: "long",
		timeStyle: "short",
		timeZone: "America/Mexico_City",
	}).format(fecha)

const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1)

export async function generarConstancia(
	datos: DatosConstancia,
	opciones: { persistir?: boolean } = {},
): Promise<{ ruta: string; hash: string; bytes: Uint8Array }> {
	const pdf = await PDFDocument.create()
	const normal = await pdf.embedFont(StandardFonts.Helvetica)
	const negrita = await pdf.embedFont(StandardFonts.HelveticaBold)
	const mono = await pdf.embedFont(StandardFonts.CourierBold)
	const pagina: PDFPage = pdf.addPage([ANCHO_PAGINA, ALTO_PAGINA])

	const folio = datos.cita?.folio ?? datos.donador.codigoRegistro
	pdf.setTitle(`Comprobante de cita - ${folio}`)
	pdf.setAuthor("RedVida")
	pdf.setSubject("Comprobante de cita para toma de muestra")
	pdf.setCreationDate(datos.fechaAceptacion)

	const texto = (
		valor: string,
		x: number,
		y: number,
		opciones: { size?: number; font?: typeof normal; color?: ReturnType<typeof rgb> } = {},
	) =>
		pagina.drawText(sanitizar(valor), {
			x,
			y,
			size: opciones.size ?? 10,
			font: opciones.font ?? normal,
			color: opciones.color ?? NEGRO,
		})

	// --- Encabezado ---------------------------------------------------------
	pagina.drawRectangle({ x: 0, y: ALTO_PAGINA - 86, width: ANCHO_PAGINA, height: 86, color: ROJO })
	texto("RedVida", MARGEN, ALTO_PAGINA - 42, { size: 22, font: negrita, color: rgb(1, 1, 1) })
	texto("Comprobante de cita para toma de muestra", MARGEN, ALTO_PAGINA - 64, {
		size: 11,
		color: rgb(0.95, 0.9, 0.91),
	})

	// --- Folio + QR ---------------------------------------------------------
	let y = ALTO_PAGINA - 86 - 28
	const altoTarjeta = 150
	pagina.drawRectangle({
		x: MARGEN,
		y: y - altoTarjeta,
		width: ANCHO_UTIL,
		height: altoTarjeta,
		color: FONDO,
		borderColor: rgb(0.88, 0.88, 0.9),
		borderWidth: 0.8,
	})

	texto("FOLIO DE CITA", MARGEN + 20, y - 28, { size: 9, font: negrita, color: GRIS })
	texto(folio, MARGEN + 20, y - 54, { size: 26, font: mono, color: ROJO })

	if (datos.cita) {
		texto("FECHA", MARGEN + 20, y - 84, { size: 8.5, font: negrita, color: GRIS })
		texto(mayuscula(fechaLarga(datos.cita.fecha)), MARGEN + 20, y - 100, { size: 12, font: negrita })
		texto("HORA", MARGEN + 20, y - 122, { size: 8.5, font: negrita, color: GRIS })
		texto(`${datos.cita.hora} h`, MARGEN + 20, y - 138, { size: 12, font: negrita })
	} else {
		texto("Sin cita programada al emitir este comprobante.", MARGEN + 20, y - 90, {
			size: 10,
			color: GRIS,
		})
	}

	// El QR codifica solo el folio, para que quien atiende lo escanee y busque la cita.
	const qrPng = await QRCode.toBuffer(folio, { type: "png", margin: 1, width: 360, errorCorrectionLevel: "M" })
	const imagenQr = await pdf.embedPng(qrPng)
	const ladoQr = 112
	pagina.drawImage(imagenQr, {
		x: MARGEN + ANCHO_UTIL - ladoQr - 20,
		y: y - 20 - ladoQr,
		width: ladoQr,
		height: ladoQr,
	})
	texto("Muéstrelo al llegar", MARGEN + ANCHO_UTIL - ladoQr - 20 + 20, y - 20 - ladoQr - 11, {
		size: 7.5,
		color: GRIS,
	})
	y -= altoTarjeta + 28

	// --- Datos de la persona ------------------------------------------------
	const nombreCompleto = [datos.donador.nombre, datos.donador.apellidoPat, datos.donador.apellidoMat]
		.filter(Boolean)
		.join(" ")

	texto("Datos del donador", MARGEN, y, { size: 12, font: negrita, color: ROJO })
	y -= 8
	pagina.drawLine({ start: { x: MARGEN, y }, end: { x: MARGEN + ANCHO_UTIL, y }, thickness: 0.6, color: rgb(0.85, 0.85, 0.87) })
	y -= 18

	const filas: [string, string][] = [
		["Nombre", nombreCompleto],
		["CURP", datos.donador.curp],
		["Correo electrónico", datos.donador.email],
		["Código de registro", datos.donador.codigoRegistro],
	]
	for (const [etiqueta, valor] of filas) {
		texto(`${etiqueta}:`, MARGEN, y, { size: 9.5, font: negrita, color: GRIS })
		texto(valor, MARGEN + 130, y, { size: 10 })
		y -= 18
	}
	y -= 14

	// --- Indicaciones -------------------------------------------------------
	texto("Qué debe llevar y hacer", MARGEN, y, { size: 12, font: negrita, color: ROJO })
	y -= 8
	pagina.drawLine({ start: { x: MARGEN, y }, end: { x: MARGEN + ANCHO_UTIL, y }, thickness: 0.6, color: rgb(0.85, 0.85, 0.87) })
	y -= 18
	const indicaciones = [
		"Preséntese con una identificación oficial vigente y este comprobante (impreso o en pantalla).",
		"Muestre el código QR a la persona que le atienda.",
		"La toma es un hisopado de mejilla: dura menos de cinco minutos, no duele y no requiere ayuno.",
		"Evite comer, beber o masticar chicle durante los 30 minutos previos.",
		"Llegue 10 minutos antes de su hora.",
	]
	for (const linea of indicaciones) {
		texto("-", MARGEN + 4, y, { size: 10 })
		texto(linea, MARGEN + 16, y, { size: 10 })
		y -= 16
	}
	y -= 10

	// --- Aviso --------------------------------------------------------------
	const altoAviso = 52
	pagina.drawRectangle({ x: MARGEN, y: y - altoAviso, width: ANCHO_UTIL, height: altoAviso, color: rgb(1, 0.97, 0.92), borderColor: rgb(0.95, 0.8, 0.5), borderWidth: 0.8 })
	texto("Importante", MARGEN + 14, y - 18, { size: 9.5, font: negrita, color: rgb(0.55, 0.32, 0.02) })
	texto(
		"Su incorporación al registro de donadores se concreta hasta que se presente a esta cita y se",
		MARGEN + 14,
		y - 32,
		{ size: 9, color: rgb(0.4, 0.25, 0.03) },
	)
	texto("le tome la muestra. Antes de eso, este documento solo acredita su cita.", MARGEN + 14, y - 44, {
		size: 9,
		color: rgb(0.4, 0.25, 0.03),
	})
	y -= altoAviso + 28

	// --- Firma --------------------------------------------------------------
	if (datos.firmaBase64) {
		try {
			const limpio = datos.firmaBase64.replace(/^data:image\/png;base64,/, "")
			const imagen = await pdf.embedPng(Buffer.from(limpio, "base64"))
			const escala = Math.min(180 / imagen.width, 60 / imagen.height, 1)
			const ancho = imagen.width * escala
			const alto = imagen.height * escala
			pagina.drawImage(imagen, { x: MARGEN, y: y - alto, width: ancho, height: alto })
			y -= alto + 4
			pagina.drawLine({ start: { x: MARGEN, y }, end: { x: MARGEN + 200, y }, thickness: 0.6, color: GRIS })
			y -= 12
			texto(`Consentimiento informado firmado el ${fechaHora(datos.fechaAceptacion)}`, MARGEN, y, {
				size: 8,
				color: GRIS,
			})
		} catch {
			// Una firma corrupta no debe impedir emitir el comprobante.
		}
	}

	// --- Pie ----------------------------------------------------------------
	pagina.drawLine({ start: { x: MARGEN, y: 52 }, end: { x: MARGEN + ANCHO_UTIL, y: 52 }, thickness: 0.5, color: rgb(0.85, 0.85, 0.87) })
	texto("RedVida · Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas", MARGEN, 38, {
		size: 7.5,
		color: GRIS,
	})

	const bytes = await pdf.save()
	const hash = createHash("sha256").update(bytes).digest("hex")

	// Una reimpresión devuelve los bytes sin tocar el archivo ni el hash que ya
	// quedaron registrados con el consentimiento.
	if (opciones.persistir === false) return { ruta: "", hash, bytes }

	await fs.mkdir(environment.storage.consentimientos, { recursive: true })
	const nombreArchivo = `${folio}-${datos.donador.codigoRegistro}-${datos.fechaAceptacion.getTime()}.pdf`
	const ruta = path.join(environment.storage.consentimientos, nombreArchivo)
	await fs.writeFile(ruta, bytes)

	return { ruta, hash, bytes }
}
