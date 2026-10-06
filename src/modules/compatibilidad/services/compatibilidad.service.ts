import { Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { AuthPayload } from "@/types/controller"
import matchingService, {
	CriterioBusqueda,
	HlaPaciente,
	ResultadoDonador,
} from "./matching.service"

/**
 * Búsquedas de compatibilidad y revelación de identidad.
 *
 * Dos operaciones con exigencias de auditoría distintas:
 *
 * - **Buscar** queda registrado en `rv_busqueda` junto con los resultados que
 *   se mostraron. Persistir los resultados permite responder la pregunta que
 *   importa en una auditoría —"¿a qué donadores tuvo acceso este usuario?"— y
 *   no solo "¿cuántos obtuvo?".
 * - **Revelar** es la operación de mayor sensibilidad del sistema: el único
 *   punto donde un código se traduce a una persona. Exige permiso dedicado,
 *   justificación escrita y queda en `rv_revelacion`, que es inmutable.
 */

const JUSTIFICACION_MINIMA = 20

class CompatibilidadService {
	constructor() {
		this.buscar = this.buscar.bind(this)
		this.historial = this.historial.bind(this)
		this.detalle = this.detalle.bind(this)
		this.revelar = this.revelar.bind(this)
	}

	async buscar(opciones: {
		usuario: AuthPayload
		hlaPaciente: HlaPaciente
		criterio: CriterioBusqueda
		puntajeMinimo?: number
		referenciaCaso?: string | null
		ip?: string | null
	}) {
		const { usuario, hlaPaciente, criterio, referenciaCaso, ip } = opciones

		const { resultados, duracionMs, evaluados } = await matchingService.buscar({
			hlaPaciente,
			criterio,
			puntajeMinimo: opciones.puntajeMinimo,
		})

		const mejorGrado = resultados.length > 0 ? (resultados[0]?.puntaje ?? null) : null

		const busquedaId = await sequelize.transaction(async (transaction: Transaction) => {
			const busqueda = await db.RV_BUSQUEDA.create(
				{
					usuario_id: usuario.id,
					referencia_caso: referenciaCaso ?? null,
					hla_paciente: hlaPaciente,
					criterio,
					puntaje_minimo: opciones.puntajeMinimo ?? 0,
					total_resultados: resultados.length,
					mejor_grado: mejorGrado,
					duracion_ms: duracionMs,
					ip: ip ?? null,
				},
				{ transaction },
			)

			// Se guarda la foto de lo que se mostró, en orden.
			for (const [indice, resultado] of resultados.entries()) {
				await db.RV_BUSQUEDA_RESULTADO.create(
					{
						busqueda_id: busqueda.id,
						codigo_registro: resultado.codigo_registro,
						puntaje: resultado.puntaje,
						grado: resultado.grado,
						detalle: resultado.detalle,
						requiere_confirmacion: resultado.requiere_confirmacion,
						posicion: indice + 1,
					},
					{ transaction },
				)
			}

			return busqueda.id
		})

		return {
			busqueda_id: String(busquedaId),
			criterio,
			total_resultados: resultados.length,
			donadores_evaluados: evaluados,
			mejor_grado: mejorGrado,
			duracion_ms: duracionMs,
			resultados,
		}
	}

	/** Historial de búsquedas. Incluye el HLA consultado: es dato clínico sensible. */
	async historial(opciones: { usuarioId?: number | null; page: number; limit: number }) {
		const where: Record<string, unknown> = {}
		if (opciones.usuarioId) where.usuario_id = opciones.usuarioId

		const { rows, count } = await db.RV_BUSQUEDA.findAndCountAll({
			where,
			attributes: [
				"id",
				"usuario_id",
				"referencia_caso",
				"criterio",
				"total_resultados",
				"mejor_grado",
				"duracion_ms",
				"createdAt",
			],
			order: [["createdAt", "DESC"]],
			limit: opciones.limit,
			offset: (opciones.page - 1) * opciones.limit,
			raw: true,
		})

		return {
			busquedas: rows.map((fila) => ({ ...fila, id: String(fila.id) })),
			total: count,
		}
	}

	async detalle(busquedaId: string) {
		const busqueda = await db.RV_BUSQUEDA.findByPk(busquedaId, { raw: true })
		if (!busqueda) throw new Error("Busqueda not found")

		const resultados = await db.RV_BUSQUEDA_RESULTADO.findAll({
			where: { busqueda_id: busquedaId },
			order: [["posicion", "ASC"]],
			raw: true,
		})

		return {
			...busqueda,
			id: String(busqueda.id),
			resultados: resultados.map((fila) => ({ ...fila, id: String(fila.id), busqueda_id: String(fila.busqueda_id) })),
		}
	}

	/**
	 * Traduce un código de registro a la identidad del donador.
	 *
	 * **Es la única operación del sistema que levanta la seudonimización.** Se
	 * registra en `rv_revelacion` —tabla inmutable— antes de devolver nada, para
	 * que no exista forma de revelar sin dejar rastro: si el registro falla, la
	 * transacción se revierte y no se entregan los datos.
	 */
	async revelar(opciones: {
		usuario: AuthPayload
		codigoRegistro: string
		justificacion: string
		busquedaId?: string | null
		referenciaCaso?: string | null
		ip?: string | null
		userAgent?: string | null
	}) {
		const { usuario, codigoRegistro, justificacion } = opciones

		// El CHECK de la base exige 20 caracteres; validarlo aquí da mejor
		// mensaje y evita llegar al motor con una justificación de trámite.
		if (justificacion.trim().length < JUSTIFICACION_MINIMA) {
			throw new Error("Justification too short")
		}

		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: codigoRegistro },
		})
		if (!donador) throw new Error("Donador not found")
		if (donador.ciclo_dato !== "activo") throw new Error("Donador blocked")

		return sequelize.transaction(async (transaction: Transaction) => {
			// El registro va PRIMERO. Si algo falla después, la transacción
			// revierte y no se entregó nada; si se entregara antes de registrar,
			// un fallo dejaría una revelación sin rastro.
			await db.RV_REVELACION.create(
				{
					usuario_id: usuario.id,
					donador_id: donador.id,
					codigo_registro: codigoRegistro,
					busqueda_id: opciones.busquedaId ?? null,
					justificacion: justificacion.trim(),
					referencia_caso: opciones.referenciaCaso ?? null,
					ip: opciones.ip ?? null,
					user_agent: opciones.userAgent ?? null,
				},
				{ transaction },
			)

			await db.RV_AUDITORIA.create(
				{
					usuario_id: usuario.id,
					usuario_nombre: usuario.nombre ?? usuario.usuario,
					accion: "revelar_identidad",
					entidad: "rv_donador",
					entidad_id: String(donador.id),
					datos_despues: {
						codigo_registro: codigoRegistro,
						referencia_caso: opciones.referenciaCaso ?? null,
					},
					ip: opciones.ip ?? null,
					user_agent: opciones.userAgent ?? null,
				},
				{ transaction },
			)

			return {
				codigo_registro: codigoRegistro,
				nombre: donador.nombre,
				apellido_pat: donador.apellido_pat,
				apellido_mat: donador.apellido_mat,
				email: donador.email,
				telefono: donador.telefono,
				celular: donador.celular,
				fecha_nacimiento: donador.fecha_nacimiento,
				estatus: donador.estatus,
				/** Se devuelve para que la interfaz pueda recordarlo al operador. */
				revelacion_registrada: true,
			}
		})
	}
}

export default new CompatibilidadService()
export type { ResultadoDonador }
