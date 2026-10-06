import { randomInt } from "node:crypto"

import { Op, QueryTypes } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { Mailer, registrarAuditoria } from "@/core"
import type {
	EstatusArco,
	TipoArco,
} from "@/modules/cumplimiento/models/RV_SOLICITUD_ARCO"
import { hashEmail } from "@/modules/donadores/donadores.format"
import { calcularFechaLimiteArco, obtenerResponsable } from "./config-cumplimiento.service"

/**
 * Derechos ARCO y revocación del consentimiento.
 *
 * Este módulo es el que hace que el registro pueda operar conforme a la ley de
 * datos personales. Dos decisiones lo gobiernan:
 *
 * 1. **Recibir una solicitud no es resolverla.** El formulario público solo
 *    crea un expediente con folio y plazo. Ningún dato del padrón se toca hasta
 *    que una persona con `arco:resolve` acredita al titular y resuelve. Si el
 *    formulario pudiera revocar por sí mismo, cualquiera podría dar de baja a
 *    un donador ajeno escribiendo su correo.
 *
 * 2. **El folio es una credencial.** Es lo único que se pide para consultar el
 *    estado de una solicitud, así que se genera aleatorio y no correlativo: con
 *    folios secuenciales, quien tuviera el suyo podría leer los de los demás.
 */

/** Alfabeto sin caracteres que se confunden al dictar por teléfono (0/O, 1/I/L). */
const ALFABETO_FOLIO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

function generarFolio(): string {
	const anio = new Date().getUTCFullYear()
	let sufijo = ""
	for (let i = 0; i < 8; i += 1) {
		sufijo += ALFABETO_FOLIO[randomInt(ALFABETO_FOLIO.length)]
	}
	return `ARCO-${anio}-${sufijo}`
}

/** Reintenta ante la colisión —astronómicamente improbable— del folio aleatorio. */
async function folioDisponible(): Promise<string> {
	for (let intento = 0; intento < 5; intento += 1) {
		const folio = generarFolio()
		const existe = await db.RV_SOLICITUD_ARCO.findOne({
			where: { folio },
			paranoid: false,
			attributes: ["id"],
		})
		if (!existe) return folio
	}
	throw new Error("Unable to generate folio")
}

export const TIPOS_ARCO: TipoArco[] = [
	"acceso",
	"rectificacion",
	"cancelacion",
	"oposicion",
	"portabilidad",
	"revocacion",
]

/** Descripción en lenguaje llano de cada derecho, para el formulario público. */
export const CATALOGO_DERECHOS = [
	{
		clave: "acceso",
		titulo: "Acceso",
		descripcion: "Saber qué datos suyos tenemos, de dónde salieron y para qué los usamos.",
	},
	{
		clave: "rectificacion",
		titulo: "Rectificación",
		descripcion: "Corregir un dato suyo que esté equivocado o incompleto.",
	},
	{
		clave: "cancelacion",
		titulo: "Cancelación",
		descripcion: "Pedir que eliminemos sus datos del registro cuando ya no sean necesarios.",
	},
	{
		clave: "oposicion",
		titulo: "Oposición",
		descripcion: "Pedir que dejemos de usar sus datos para una finalidad concreta.",
	},
	{
		clave: "portabilidad",
		titulo: "Portabilidad",
		descripcion: "Recibir una copia de sus datos en un formato que pueda llevarse a otro lado.",
	},
	{
		clave: "revocacion",
		titulo: "Revocación del consentimiento",
		descripcion:
			"Retirar su consentimiento y salir del registro de donadores. Puede hacerlo en cualquier momento y sin dar explicaciones.",
	},
] as const

export interface EntradaSolicitud {
	tipo: TipoArco
	solicitanteNombre: string
	solicitanteEmail: string
	solicitanteTelefono?: string | null
	descripcion: string
	/** Opcional: permite vincular la solicitud con el expediente del titular. */
	codigoRegistro?: string | null
	ip?: string | null
	userAgent?: string | null
}

/**
 * Registra una solicitud pública y devuelve el folio.
 *
 * La vinculación con el padrón (`donador_id`) solo se hace cuando el código de
 * registro **y** el correo coinciden con un donador existente. Coincidir en uno
 * solo no basta: el código lo tiene el titular, pero el correo lo puede escribir
 * cualquiera, y al revés. Aun coincidiendo ambos, la vinculación es únicamente
 * un indicio para quien resuelve, nunca una autorización: la acreditación
 * formal de identidad la hace una persona antes de resolver.
 */
export async function crearSolicitud(entrada: EntradaSolicitud) {
	if (!TIPOS_ARCO.includes(entrada.tipo)) {
		throw new Error("Invalid ARCO type")
	}

	const email = entrada.solicitanteEmail.trim().toLowerCase()
	const { fechaLimite, diasHabiles, confirmado } = await calcularFechaLimiteArco()

	let donadorId: number | null = null
	if (entrada.codigoRegistro) {
		const donador = await db.RV_DONADOR.findOne({
			where: {
				codigo_registro: entrada.codigoRegistro.trim().toUpperCase(),
				email_hash: hashEmail(email),
			},
			attributes: ["id"],
		})
		donadorId = donador ? Number(donador.id) : null
	}

	const folio = await folioDisponible()

	const solicitud = await db.RV_SOLICITUD_ARCO.create({
		folio,
		donador_id: donadorId,
		tipo: entrada.tipo,
		solicitante_nombre: entrada.solicitanteNombre.trim(),
		solicitante_email: email,
		solicitante_telefono: entrada.solicitanteTelefono?.trim() || null,
		descripcion: entrada.descripcion.trim(),
		fecha_limite_respuesta: fechaLimite,
	})

	await registrarAuditoria({
		accion: "arco_solicitud_recibida",
		entidad: "rv_solicitud_arco",
		entidadId: solicitud.id,
		// El folio no se audita: la bitácora la leen operadores, y el folio es
		// la credencial con la que el titular consulta su expediente.
		datosDespues: { tipo: entrada.tipo, vinculada: donadorId !== null },
		ip: entrada.ip,
		userAgent: entrada.userAgent,
	})

	await notificarAcuseRecibo({
		email,
		nombre: entrada.solicitanteNombre,
		folio,
		tipo: entrada.tipo,
		fechaLimite,
	})

	return {
		folio,
		tipo: entrada.tipo,
		fecha_limite_respuesta: fechaLimite,
		plazo_dias_habiles: diasHabiles,
		/** FALSE mientras el plazo legal no esté confirmado por el área jurídica. */
		plazo_confirmado: confirmado,
	}
}

/**
 * Consulta pública por folio.
 *
 * Devuelve deliberadamente poco: estado, fechas y respuesta. No devuelve el
 * nombre ni el correo del solicitante ni el vínculo con el padrón — quien
 * tuviera un folio ajeno no debe poder deducir de él quién lo presentó.
 */
export async function consultarPorFolio(folio: string) {
	const solicitud = await db.RV_SOLICITUD_ARCO.findOne({
		where: { folio: folio.trim().toUpperCase() },
	})
	if (!solicitud) throw new Error("Request not found")

	return {
		folio: solicitud.folio,
		tipo: solicitud.tipo,
		estatus: solicitud.estatus,
		fecha_solicitud: solicitud.fecha_solicitud,
		fecha_limite_respuesta: solicitud.fecha_limite_respuesta,
		fecha_respuesta: solicitud.fecha_respuesta,
		respuesta: solicitud.respuesta,
		semaforo: semaforoDe(solicitud.fecha_limite_respuesta, solicitud.estatus),
	}
}

export type Semaforo = "verde" | "ambar" | "rojo" | "cerrada"

/**
 * Semáforo de vencimiento.
 *
 * Ámbar a tres días o menos, rojo una vez vencido. El umbral está en días
 * naturales a propósito, no hábiles: es una alerta para que alguien actúe, y un
 * fin de semana de por medio hace la alerta más urgente, no menos.
 */
export function semaforoDe(fechaLimite: string, estatus: EstatusArco): Semaforo {
	if (estatus === "atendida" || estatus === "improcedente") return "cerrada"

	const hoy = new Date()
	const limite = new Date(`${fechaLimite}T23:59:59Z`)
	const dias = Math.floor((limite.getTime() - hoy.getTime()) / 86_400_000)

	if (dias < 0) return "rojo"
	if (dias <= 3) return "ambar"
	return "verde"
}

export interface FiltrosBandeja {
	estatus?: EstatusArco
	tipo?: TipoArco
	/** Solo las que siguen abiertas. Es la vista por defecto del panel. */
	soloAbiertas?: boolean
	pagina?: number
	porPagina?: number
}

const ESTATUS_ABIERTOS: EstatusArco[] = ["recibida", "en_analisis", "prevencion", "procedente"]

/** Bandeja administrativa, ordenada por urgencia: primero lo que vence antes. */
export async function listarSolicitudes(filtros: FiltrosBandeja) {
	const pagina = Math.max(1, filtros.pagina ?? 1)
	const porPagina = Math.min(100, Math.max(1, filtros.porPagina ?? 25))

	const where: Record<string, unknown> = {}
	if (filtros.estatus) where.estatus = filtros.estatus
	else if (filtros.soloAbiertas) where.estatus = { [Op.in]: ESTATUS_ABIERTOS }
	if (filtros.tipo) where.tipo = filtros.tipo

	const { rows, count } = await db.RV_SOLICITUD_ARCO.findAndCountAll({
		where,
		order: [
			// Las abiertas primero y, dentro de ellas, la más próxima a vencer.
			["fecha_limite_respuesta", "ASC"],
			["id", "DESC"],
		],
		limit: porPagina,
		offset: (pagina - 1) * porPagina,
	})

	return {
		solicitudes: rows.map((s) => ({
			id: s.id,
			folio: s.folio,
			tipo: s.tipo,
			estatus: s.estatus,
			solicitante_nombre: s.solicitante_nombre,
			solicitante_email: s.solicitante_email,
			vinculada: s.donador_id !== null,
			fecha_solicitud: s.fecha_solicitud,
			fecha_limite_respuesta: s.fecha_limite_respuesta,
			fecha_respuesta: s.fecha_respuesta,
			semaforo: semaforoDe(s.fecha_limite_respuesta, s.estatus),
		})),
		total: count,
		pagina,
		por_pagina: porPagina,
	}
}

/** Conteo por semáforo. Alimenta la alerta del tablero. */
export async function resumenBandeja() {
	const abiertas = await db.RV_SOLICITUD_ARCO.findAll({
		where: { estatus: { [Op.in]: ESTATUS_ABIERTOS } },
		attributes: ["fecha_limite_respuesta", "estatus"],
	})

	const conteo = { verde: 0, ambar: 0, rojo: 0 }
	for (const solicitud of abiertas) {
		const color = semaforoDe(solicitud.fecha_limite_respuesta, solicitud.estatus)
		if (color !== "cerrada") conteo[color] += 1
	}

	return {
		abiertas: abiertas.length,
		...conteo,
		/** TRUE cuando hay algo vencido o a punto: el tablero lo muestra en rojo. */
		requiere_atencion: conteo.rojo > 0 || conteo.ambar > 0,
	}
}

export interface EntradaResolucion {
	solicitudId: number | string
	estatus: EstatusArco
	respuesta?: string | null
	/** Vincula la solicitud con un expediente tras acreditar la identidad. */
	codigoRegistro?: string | null
	usuarioId: number
	usuarioNombre?: string | null
	ip?: string | null
}

/** Actualiza el estado de una solicitud y notifica al titular si se cierra. */
export async function resolverSolicitud(entrada: EntradaResolucion) {
	const solicitud = await db.RV_SOLICITUD_ARCO.findByPk(entrada.solicitudId)
	if (!solicitud) throw new Error("Request not found")

	if (solicitud.estatus === "atendida" || solicitud.estatus === "improcedente") {
		throw new Error("Request already closed")
	}

	const cierra = entrada.estatus === "atendida" || entrada.estatus === "improcedente"
	if (cierra && !entrada.respuesta?.trim()) {
		// La restricción `ck_rv_arco_cierre` ya lo impide en la base, pero el
		// mensaje del error de la base no le sirve a quien está en el panel.
		throw new Error("Response required")
	}

	const antes = {
		estatus: solicitud.estatus,
		donador_id: solicitud.donador_id,
	}

	if (entrada.codigoRegistro) {
		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: entrada.codigoRegistro.trim().toUpperCase() },
			attributes: ["id"],
		})
		if (!donador) throw new Error("Donor not found")
		solicitud.donador_id = Number(donador.id)
	}

	solicitud.estatus = entrada.estatus
	solicitud.usuario_atiende = entrada.usuarioId
	if (cierra) {
		solicitud.fecha_respuesta = new Date()
		solicitud.respuesta = entrada.respuesta!.trim()
	}
	await solicitud.save()

	await registrarAuditoria({
		usuarioId: entrada.usuarioId,
		usuarioNombre: entrada.usuarioNombre,
		accion: "arco_solicitud_resuelta",
		entidad: "rv_solicitud_arco",
		entidadId: solicitud.id,
		datosAntes: antes,
		datosDespues: { estatus: solicitud.estatus, donador_id: solicitud.donador_id },
		ip: entrada.ip,
	})

	if (cierra) {
		await notificarResolucion({
			email: solicitud.solicitante_email,
			nombre: solicitud.solicitante_nombre,
			folio: solicitud.folio,
			estatus: solicitud.estatus,
			respuesta: solicitud.respuesta ?? "",
		})
	}

	return {
		id: solicitud.id,
		folio: solicitud.folio,
		estatus: solicitud.estatus,
		semaforo: semaforoDe(solicitud.fecha_limite_respuesta, solicitud.estatus),
	}
}

export interface EntradaRevocacion {
	solicitudId: number | string
	alcance: "total" | "solo_contacto"
	motivo?: string | null
	usuarioId: number
	usuarioNombre?: string | null
	ip?: string | null
}

/**
 * Procesa una revocación de consentimiento.
 *
 * El efecto en cascada —bloquear el ciclo del dato, dar de baja al donador y
 * retirar su perfil HLA de las búsquedas— lo ejecuta el trigger
 * `fn_procesar_revocacion()` al insertar en `rv_revocacion_consentimiento`.
 * Vive en la base y no aquí a propósito: así la baja ocurre aunque alguien
 * inserte la revocación por SQL directo, sin pasar por la API.
 *
 * Todo va en una transacción. Una revocación a medias —registrada pero sin
 * aplicar, o al revés— dejaría a un donador visible en búsquedas después de
 * haber pedido salir, que es exactamente el incumplimiento que esto evita.
 */
export async function procesarRevocacion(entrada: EntradaRevocacion) {
	return sequelize.transaction(async (transaction) => {
		const solicitud = await db.RV_SOLICITUD_ARCO.findByPk(entrada.solicitudId, { transaction })
		if (!solicitud) throw new Error("Request not found")
		if (!solicitud.donador_id) throw new Error("Request not linked")

		// Una solicitud se revoca una sola vez. Sin esta comprobación, pulsar dos
		// veces el botón del panel dejaba dos revocaciones para el mismo hecho:
		// el efecto sobre el padrón es idéntico, pero el expediente legal deja de
		// reflejar lo que realmente ocurrió, y es justo ese expediente el que hay
		// que poder mostrar ante la autoridad.
		const previa = await db.RV_REVOCACION_CONSENTIMIENTO.findOne({
			where: { solicitud_arco_id: solicitud.id },
			transaction,
		})
		if (previa) throw new Error("Already revoked")

		const donador = await db.RV_DONADOR.findByPk(solicitud.donador_id, { transaction })
		if (!donador) throw new Error("Donor not found")

		const antes = {
			estatus: donador.estatus,
			ciclo_dato: donador.ciclo_dato,
		}

		const revocacion = await db.RV_REVOCACION_CONSENTIMIENTO.create(
			{
				donador_id: Number(solicitud.donador_id),
				solicitud_arco_id: solicitud.id,
				alcance: entrada.alcance,
				motivo: entrada.motivo?.trim() || null,
				procesada: true,
				procesada_por: entrada.usuarioId,
				fecha_procesamiento: new Date(),
			},
			{ transaction },
		)

		// El trigger ya modificó `rv_donador`; se relee para auditar el estado
		// real resultante en vez de suponerlo.
		await donador.reload({ transaction })

		const [{ ocultos }] = await sequelize.query<{ ocultos: string }>(
			`SELECT CAST(COUNT(*) AS nvarchar(20)) AS ocultos
			   FROM rv_donador_hla
			  WHERE codigo_registro = :codigo AND disponible = 0`,
			{
				type: QueryTypes.SELECT,
				replacements: { codigo: donador.codigo_registro },
				transaction,
			},
		)

		await registrarAuditoria({
			usuarioId: entrada.usuarioId,
			usuarioNombre: entrada.usuarioNombre,
			accion: "consentimiento_revocado",
			entidad: "rv_donador",
			entidadId: donador.id,
			datosAntes: antes,
			datosDespues: {
				estatus: donador.estatus,
				ciclo_dato: donador.ciclo_dato,
				alcance: entrada.alcance,
				perfiles_hla_retirados: Number(ocultos),
				folio: solicitud.folio,
			},
			ip: entrada.ip,
		})

		await notificarRevocacion({
			email: solicitud.solicitante_email,
			nombre: solicitud.solicitante_nombre,
			folio: solicitud.folio,
			alcance: entrada.alcance,
		})

		await db.RV_REVOCACION_CONSENTIMIENTO.update(
			{ notificado_titular: true },
			{ where: { id: revocacion.id }, transaction },
		)

		return {
			folio: solicitud.folio,
			codigo_registro: donador.codigo_registro,
			estatus: donador.estatus,
			ciclo_dato: donador.ciclo_dato,
			perfiles_hla_retirados: Number(ocultos),
			alcance: entrada.alcance,
		}
	})
}

// ---------------------------------------------------------------------------
// Notificaciones
// ---------------------------------------------------------------------------
// Ninguna lanza: un fallo de SMTP no puede deshacer una revocación ya aplicada
// ni impedir que se registre una solicitud. El fallo queda en el log y el
// campo `notificado_titular` permite reintentar después.

const ETIQUETA_TIPO: Record<TipoArco, string> = {
	acceso: "acceso a sus datos",
	rectificacion: "rectificación de sus datos",
	cancelacion: "cancelación de sus datos",
	oposicion: "oposición al tratamiento",
	portabilidad: "portabilidad de sus datos",
	revocacion: "revocación de su consentimiento",
}

async function notificarAcuseRecibo(datos: {
	email: string
	nombre: string
	folio: string
	tipo: TipoArco
	fechaLimite: string
}) {
	const responsable = await obtenerResponsable()
	await Mailer.send({
		to: datos.email,
		subject: `Recibimos su solicitud · Folio ${datos.folio}`,
		html: `
			<p>Estimada persona ${escapar(datos.nombre)}:</p>
			<p>Recibimos su solicitud de <strong>${ETIQUETA_TIPO[datos.tipo]}</strong>.</p>
			<p>Su folio es <strong style="font-size:1.2em">${datos.folio}</strong>. Consérvelo: es
			   con lo que puede consultar el avance de su solicitud.</p>
			<p>Le responderemos a más tardar el <strong>${datos.fechaLimite}</strong>.</p>
			<p>Si tiene dudas, escriba a ${escapar(responsable.email || "")}.</p>
			<p>RedVida · Registro Público de Donadores Voluntarios de Células Madre</p>
		`,
	})
}

async function notificarResolucion(datos: {
	email: string
	nombre: string
	folio: string
	estatus: EstatusArco
	respuesta: string
}) {
	await Mailer.send({
		to: datos.email,
		subject: `Respuesta a su solicitud · Folio ${datos.folio}`,
		html: `
			<p>Estimada persona ${escapar(datos.nombre)}:</p>
			<p>Su solicitud con folio <strong>${datos.folio}</strong> fue resuelta como
			   <strong>${datos.estatus === "atendida" ? "procedente y atendida" : "improcedente"}</strong>.</p>
			<blockquote style="border-left:3px solid #ccc;padding-left:12px">${escapar(datos.respuesta)}</blockquote>
			<p>RedVida</p>
		`,
	})
}

async function notificarRevocacion(datos: {
	email: string
	nombre: string
	folio: string
	alcance: "total" | "solo_contacto"
}) {
	const total = datos.alcance === "total"
	await Mailer.send({
		to: datos.email,
		subject: `Su consentimiento fue revocado · Folio ${datos.folio}`,
		html: `
			<p>Estimada persona ${escapar(datos.nombre)}:</p>
			<p>Procesamos su solicitud con folio <strong>${datos.folio}</strong>.</p>
			${
				total
					? `<p>Su registro fue dado de baja. <strong>Su perfil ya no participa en ninguna
					   búsqueda de compatibilidad</strong>, con efecto inmediato.</p>
					   <p>Conservamos únicamente el registro de que usted ejerció este derecho, porque
					   la propia ley nos obliga a poder acreditarlo.</p>`
					: `<p>Dejaremos de contactarle. Su perfil permanece en el registro para las
					   búsquedas de compatibilidad; si desea salir por completo, puede presentar una
					   nueva solicitud de revocación total.</p>`
			}
			<p>Gracias por haber formado parte del registro.</p>
			<p>RedVida</p>
		`,
	})
}

/** Escape mínimo: el nombre y la respuesta viajan a una plantilla HTML. */
const escapar = (texto: string): string =>
	texto
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")

export default {
	crearSolicitud,
	consultarPorFolio,
	listarSolicitudes,
	resumenBandeja,
	resolverSolicitud,
	procesarRevocacion,
}
