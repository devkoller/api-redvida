import fs from "fs/promises"
import { Op } from "sequelize"

import db from "@/config/db/redvida"
import { environment } from "@/config/environment"
import { Mailer } from "@/core"
import { SESION_MINUTOS, emitirSesionDonador } from "@/middlewares"
import { generarConstancia } from "@/modules/consentimiento/services/constancia-pdf.service"
import { plantillaConstancia } from "@/modules/consentimiento/services/correo.templates"
import citas, { folioCita, hhmm } from "@/modules/citas/services/citas.service"
import { crearSolicitud } from "@/modules/cumplimiento/services/arco.service"
import donadores from "@/modules/donadores/services/donadores.service"

const hoyIso = () => {
	const d = new Date()
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

const citaVista = (fila: { id: number; fecha: string; hora: string } | null) =>
	fila
		? {
				folio: folioCita(fila.id),
				fecha: String(fila.fecha),
				hora: hhmm(fila.hora),
				// Programada y con fecha pasada: la persona faltó y puede reagendar.
				vencida: String(fila.fecha) < hoyIso(),
			}
		: null

async function donadorActivo(donadorId: number) {
	const donador = await db.RV_DONADOR.findByPk(donadorId)
	if (!donador || !donador.activo || donador.ciclo_dato !== "activo") throw new Error("Donador not found")
	return donador
}

class PortalService {
	solicitarOtp(email: string, ip?: string | null) {
		return donadores.requestPortalOtp(email, ip)
	}

	async iniciarSesion(email: string, otp: string) {
		const donador = await donadores.verifyOtpByEmail(email, otp, { portal: true })
		return { token: emitirSesionDonador(donador.id), expira_en_minutos: SESION_MINUTOS }
	}

	async resumen(donadorId: number) {
		const donador = await donadorActivo(donadorId)
		const [elegibilidad, cita, baja] = await Promise.all([
			donadores.getCurrentEligibility(donadorId),
			citas.programadaDe(donadorId),
			db.RV_SOLICITUD_ARCO.findOne({
				where: { donador_id: donadorId, tipo: "cancelacion", estatus: { [Op.in]: ["recibida", "en_analisis", "prevencion"] } },
				attributes: ["folio"],
				raw: true,
			}),
		])

		return {
			nombre: donador.nombre,
			codigo_registro: donador.codigo_registro,
			estatus: donador.estatus,
			elegibilidad: elegibilidad
				? { resultado: elegibilidad.resultado, bloqueado_hasta: elegibilidad.bloqueado_hasta }
				: null,
			cita: citaVista(cita),
			baja_solicitada: baja ? { folio: baja.folio } : null,
		}
	}

	async agendar(donadorId: number, fecha: string, hora: string) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha <= hoyIso()) throw new Error("Invalid slot")
		const donador = await donadorActivo(donadorId)
		const fila = await citas.reagendar(donadorId, fecha, hora)

		// El correo no revierte nada si falla: la cita ya quedó.
		try {
			const { bytes } = await this.comprobante(donadorId)
			const cita = { folio: folioCita(fila.id), fecha, hora }
			await Mailer.send({
				to: donador.email,
				subject: `Su cita ${cita.folio} · RedVida`,
				html: plantillaConstancia({ nombre: donador.nombre, codigoRegistro: donador.codigo_registro, cita }),
				text: `Su cita ${cita.folio} quedó agendada para el ${fecha} a las ${hora}.`,
				attachments: [{ filename: `${cita.folio}.pdf`, content: Buffer.from(bytes), contentType: "application/pdf" }],
			})
		} catch (error) {
			console.warn("[portal] no se pudo enviar el correo de la cita", error)
		}
		return citaVista(fila)
	}

	async cancelarCita(donadorId: number) {
		await donadorActivo(donadorId)
		const cita = await citas.cancelarDeDonador(donadorId, "Cancelada por el donador desde el portal")
		if (!cita) throw new Error("Not found")
		return { cancelada: true }
	}

	/** PDF de la cita vigente. Reutiliza la firma ya capturada; no genera ni guarda nada nuevo. */
	async comprobante(donadorId: number) {
		const donador = await donadorActivo(donadorId)
		const fila = await citas.programadaDe(donadorId)
		if (!fila) throw new Error("Not found")

		const consentimiento = await db.RV_CONSENTIMIENTO.findOne({
			where: { donador_id: donadorId },
			order: [["fecha_aceptacion", "DESC"]],
		})
		let firmaBase64: string | null = null
		if (consentimiento?.firma_path) {
			firmaBase64 = await fs.readFile(consentimiento.firma_path).then((b) => b.toString("base64"), () => null)
		}

		const folio = folioCita(fila.id)
		const { bytes } = await generarConstancia(
			{
				donador: {
					nombre: donador.nombre,
					apellidoPat: donador.apellido_pat,
					apellidoMat: donador.apellido_mat,
					curp: donador.curp,
					email: donador.email,
					codigoRegistro: donador.codigo_registro,
				},
				versionDocumento: consentimiento?.version_documento ?? "",
				fechaAceptacion: consentimiento?.fecha_aceptacion ?? new Date(),
				cita: { folio, fecha: String(fila.fecha), hora: hhmm(fila.hora) },
				firmaBase64: consentimiento ? firmaBase64 : null,
			},
			{ persistir: false },
		)
		return { bytes, nombre: `${folio}.pdf` }
	}

	/**
	 * Solicitud de baja de datos. Se registra como solicitud ARCO de cancelación:
	 * así sigue el cauce y los plazos legales y alguien la resuelve, en lugar de
	 * borrar datos desde un clic. La identidad ya quedó acreditada por el OTP.
	 */
	async solicitarBaja(donadorId: number, motivo: string, ip?: string | null, userAgent?: string | null) {
		const donador = await donadorActivo(donadorId)
		const resumen = await this.resumen(donadorId)
		if (resumen.baja_solicitada) throw new Error("Already requested")

		const solicitud = await crearSolicitud({
			tipo: "cancelacion",
			solicitanteNombre: [donador.nombre, donador.apellido_pat, donador.apellido_mat].filter(Boolean).join(" "),
			solicitanteEmail: donador.email,
			descripcion: motivo.trim() || "Solicitud de baja de datos presentada desde el portal del donador.",
			codigoRegistro: donador.codigo_registro,
			ip,
			userAgent,
		})
		// Quien pide su baja ya no debe ser esperado en la toma de muestra.
		await citas.cancelarDeDonador(donadorId, "Baja de datos solicitada por el donador")
		return solicitud
	}
}

export default new PortalService()
