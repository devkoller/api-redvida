import { createHash } from "crypto"
import fs from "fs/promises"
import path from "path"

import db from "@/config/db/redvida"
import { environment } from "@/config/environment"
import { Mailer } from "@/core"
import { folioCita, hhmm } from "@/modules/citas/services/citas.service"
import { plantillaConstancia } from "./correo.templates"
import { generarConstancia } from "./constancia-pdf.service"
import { generarPdfConsentimiento } from "./consentimiento-pdf.service"
import { obtenerDocumento } from "./documento.service"

/**
 * Consentimiento informado.
 *
 * La pieza que da valor probatorio a todo esto es el **hash del documento**: se
 * guarda el SHA-256 del texto exacto que la persona aceptó, no una referencia a
 * "la versión vigente". Meses después, aunque el documento haya cambiado varias
 * veces, se puede recalcular el hash de cada versión archivada y determinar sin
 * ambigüedad cuál firmó.
 *
 * `rv_consentimiento` es inmutable por trigger: solo admite INSERT. No existe
 * —ni debe existir— un método aquí que actualice o borre un consentimiento.
 */

const MAX_FIRMA_BYTES = 2 * 1024 * 1024

export interface AceptarConsentimientoPayload {
	donadorId: number
	version: string
	/** SHA-256 que el cliente afirma haber leído */
	hashDocumento: string
	firmaBase64?: string | null
	acepta: boolean
	aceptaAviso: boolean
	ip?: string | null
	userAgent?: string | null
}

/** Guarda el PNG de la firma. Devuelve la ruta relativa al almacenamiento. */
async function guardarFirma(codigoRegistro: string, firmaBase64: string): Promise<string> {
	const limpio = firmaBase64.replace(/^data:image\/png;base64,/, "")
	const buffer = Buffer.from(limpio, "base64")

	// Los magic bytes de PNG. Se valida el contenido real y no el prefijo
	// `data:` que manda el cliente, que es trivial de falsificar.
	const esPng =
		buffer.length > 8 &&
		buffer[0] === 0x89 &&
		buffer[1] === 0x50 &&
		buffer[2] === 0x4e &&
		buffer[3] === 0x47
	if (!esPng) throw new Error("Invalid signature format")
	if (buffer.length > MAX_FIRMA_BYTES) throw new Error("Signature too large")

	const directorio = path.join(environment.storage.consentimientos, "firmas")
	await fs.mkdir(directorio, { recursive: true })

	const nombre = `${codigoRegistro}-${Date.now()}.png`
	const ruta = path.join(directorio, nombre)
	await fs.writeFile(ruta, buffer)
	return ruta
}

class ConsentimientoService {
	constructor() {
		this.obtenerVigente = this.obtenerVigente.bind(this)
		this.aceptar = this.aceptar.bind(this)
		this.historialPorDonador = this.historialPorDonador.bind(this)
		this.obtenerConstancia = this.obtenerConstancia.bind(this)
		this.pdfConsentimiento = this.pdfConsentimiento.bind(this)
	}

	/** Documento vigente con su hash, para que el cliente lo devuelva al firmar. */
	async obtenerVigente() {
		const documento = await obtenerDocumento()
		return {
			version: documento.version,
			contenido: documento.contenido,
			hash: documento.hash,
		}
	}

	async aceptar(payload: AceptarConsentimientoPayload) {
		const {
			donadorId,
			version,
			hashDocumento,
			firmaBase64,
			acepta,
			aceptaAviso,
			ip,
			userAgent,
		} = payload

		// La aceptación tiene que ser explícita en ambos documentos. Un default
		// a `true` convertiría el consentimiento expreso que exige la ley para
		// datos sensibles en una casilla premarcada, que es justo lo que no vale.
		if (!acepta) throw new Error("Consent not granted")
		if (!aceptaAviso) throw new Error("Privacy notice not accepted")

		const donador = await db.RV_DONADOR.findByPk(donadorId)
		if (!donador) throw new Error("Donador not found")
		if (!donador.email_verificado) throw new Error("Email not verified")
		if (!donador.activo || donador.ciclo_dato !== "activo") throw new Error("Donador not active")

		// El consentimiento se firma DESPUÉS del cuestionario: no tiene sentido
		// que alguien a quien se va a descartar por salud firme su ingreso.
		const elegibilidad = await db.RV_ELEGIBILIDAD.findOne({
			where: { donador_id: donadorId },
			order: [["createdAt", "DESC"]],
			raw: true,
		})
		if (!elegibilidad) throw new Error("Eligibility required")
		if (elegibilidad.resultado !== "apto") throw new Error("Donador not eligible")

		const documento = await obtenerDocumento(version)

		// El cliente devuelve el hash del texto que se le mostró. Si no coincide
		// con el guardado, el documento cambió mientras la persona leía y
		// estaría firmando algo distinto de lo que vio.
		if (documento.hash !== hashDocumento) throw new Error("Document hash mismatch")

		// Y solo se firma la versión vigente: si se publicó una nueva mientras la
		// persona leía, debe recargar y leer la nueva (el cliente ya trata el 409).
		const vigente = await obtenerDocumento()
		if (vigente.version !== documento.version) throw new Error("Document hash mismatch")

		const yaFirmado = await db.RV_CONSENTIMIENTO.findOne({
			where: { donador_id: donadorId, version_documento: version },
			attributes: ["id"],
			raw: true,
		})
		if (yaFirmado) throw new Error("Consent already granted")

		const fechaAceptacion = new Date()

		let firmaPath: string | null = null
		if (firmaBase64) {
			firmaPath = await guardarFirma(donador.codigo_registro, firmaBase64)
		}

		// La cita se agenda en el paso previo; el comprobante y el correo giran
		// en torno a ella.
		const citaFila = await db.RV_CITA.findOne({
			where: { donador_id: donadorId, estatus: "programada" },
			order: [["createdAt", "DESC"]],
		})
		const cita = citaFila
			? { folio: folioCita(citaFila.id), fecha: String(citaFila.fecha), hora: hhmm(citaFila.hora) }
			: null

		const constancia = await generarConstancia({
			donador: {
				nombre: donador.nombre,
				apellidoPat: donador.apellido_pat,
				apellidoMat: donador.apellido_mat,
				curp: donador.curp,
				email: donador.email,
				codigoRegistro: donador.codigo_registro,
			},
			versionDocumento: documento.version,
			fechaAceptacion,
			cita,
			firmaBase64,
		})

		// INSERT y nada más: la tabla es inmutable por trigger.
		const consentimiento = await db.RV_CONSENTIMIENTO.create({
			donador_id: donadorId,
			version_documento: documento.version,
			hash_documento: documento.hash,
			firma_path: firmaPath,
			ip_origen: ip ?? null,
			user_agent: userAgent ?? null,
			pdf_path: constancia.ruta,
			pdf_hash: constancia.hash,
			fecha_aceptacion: fechaAceptacion,
		})

		// El estatus avanza a `elegible` solo aquí: apto en el cuestionario pero
		// sin consentimiento firmado no es un donador incorporado al registro.
		await db.RV_DONADOR.update({ estatus: "elegible" }, { where: { id: donadorId } })

		// El correo va al final y su fallo no revierte nada: el consentimiento
		// ya es válido y la constancia ya está en disco.
		await Mailer.send({
			to: donador.email,
			subject: cita ? `Su cita ${cita.folio} · RedVida` : "Su comprobante · RedVida",
			html: plantillaConstancia({
				nombre: donador.nombre,
				codigoRegistro: donador.codigo_registro,
				cita,
			}),
			text: cita
				? `Su cita ${cita.folio} quedó agendada para el ${cita.fecha} a las ${cita.hora}. Adjuntamos su comprobante con el código QR. Su incorporación al registro se concreta cuando se presente y se tome su muestra.`
				: `Adjuntamos su comprobante. Código de registro: ${donador.codigo_registro}`,
			attachments: [
				{
					filename: `${cita?.folio ?? "comprobante-" + donador.codigo_registro}.pdf`,
					content: Buffer.from(constancia.bytes),
					contentType: "application/pdf",
				},
			],
		})

		return {
			id: String(consentimiento.id),
			codigo_registro: donador.codigo_registro,
			version_documento: documento.version,
			hash_documento: documento.hash,
			pdf_hash: constancia.hash,
			fecha_aceptacion: fechaAceptacion,
			estatus: "elegible" as const,
		}
	}

	/** Historial de consentimientos de un donador. Nunca expone rutas de disco. */
	async historialPorDonador(donadorId: number) {
		const donador = await db.RV_DONADOR.findByPk(donadorId, { attributes: ["id"], raw: true })
		if (!donador) throw new Error("Donador not found")

		const filas = await db.RV_CONSENTIMIENTO.findAll({
			where: { donador_id: donadorId },
			attributes: [
				"id",
				"version_documento",
				"hash_documento",
				"pdf_hash",
				"fecha_aceptacion",
			],
			order: [["fecha_aceptacion", "DESC"]],
			raw: true,
		})

		return filas.map((fila) => ({
			id: String(fila.id),
			version_documento: fila.version_documento,
			hash_documento: fila.hash_documento,
			pdf_hash: fila.pdf_hash,
			fecha_aceptacion: fila.fecha_aceptacion,
		}))
	}

	/**
	 * Recupera el PDF de una constancia y **verifica su integridad** contra el
	 * hash guardado. Si el archivo en disco fue alterado, no se entrega.
	 */
	async obtenerConstancia(consentimientoId: string, donadorId: number) {
		const fila = await db.RV_CONSENTIMIENTO.findByPk(consentimientoId)
		// Una constancia ajena responde igual que una inexistente.
		if (!fila || !fila.pdf_path || Number(fila.donador_id) !== donadorId) throw new Error("Constancia not found")

		let bytes: Buffer
		try {
			bytes = await fs.readFile(fila.pdf_path)
		} catch {
			throw new Error("Constancia not found")
		}

		const hashActual = createHash("sha256").update(bytes).digest("hex")
		if (fila.pdf_hash && hashActual !== fila.pdf_hash) {
			throw new Error("Constancia integrity failed")
		}

		return { bytes, nombre: path.basename(fila.pdf_path) }
	}
	/**
	 * PDF del consentimiento firmado, para el panel: el texto exacto de la
	 * versión aceptada, los datos de la persona, su firma y la evidencia.
	 *
	 * Antes de reproducir el texto se comprueba que su hash sea el que quedó en
	 * el consentimiento: presentar como "firmado" un texto distinto del que la
	 * persona aceptó es peor que no presentar nada.
	 */
	async pdfConsentimiento(codigoRegistro: string, consentimientoId: string) {
		if (!/^\d+$/.test(consentimientoId)) throw new Error("Consent not found")

		// Sin `raw`: CURP y correo se descifran en los getters de la instancia.
		const donador = await db.RV_DONADOR.findOne({ where: { codigo_registro: codigoRegistro } })
		if (!donador) throw new Error("Donador not found")

		const fila = await db.RV_CONSENTIMIENTO.findByPk(consentimientoId, { raw: true })
		// Un consentimiento de otra persona responde igual que uno inexistente.
		if (!fila || Number(fila.donador_id) !== Number(donador.id)) throw new Error("Consent not found")

		let documento: Awaited<ReturnType<typeof obtenerDocumento>>
		try {
			documento = await obtenerDocumento(fila.version_documento)
		} catch {
			throw new Error("Consent document missing")
		}
		if (documento.hash !== fila.hash_documento) throw new Error("Consent document mismatch")

		let firmaPng: Buffer | null = null
		let firmaFaltante = false
		if (fila.firma_path) {
			try {
				const bytes = await fs.readFile(fila.firma_path)
				firmaPng = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 ? bytes : null
				firmaFaltante = firmaPng === null
			} catch {
				firmaFaltante = true
			}
		}

		const bytes = await generarPdfConsentimiento({
			donador: {
				nombre: donador.nombre,
				apellidoPat: donador.apellido_pat,
				apellidoMat: donador.apellido_mat,
				curp: donador.curp,
				email: donador.email,
				codigoRegistro: donador.codigo_registro,
				fechaNacimiento: donador.fecha_nacimiento
					? (donador.fecha_nacimiento as unknown) instanceof Date
						? (donador.fecha_nacimiento as unknown as Date).toISOString().slice(0, 10)
						: String(donador.fecha_nacimiento)
					: null,
			},
			documento,
			consentimiento: {
				id: String(fila.id),
				fechaAceptacion: new Date(fila.fecha_aceptacion),
				ip: fila.ip_origen,
				userAgent: fila.user_agent,
			},
			firmaPng,
			firmaFaltante,
		})

		return {
			bytes,
			nombre: `consentimiento-${donador.codigo_registro}-${documento.version}.pdf`,
			version: documento.version,
		}
	}
}

export default new ConsentimientoService()
