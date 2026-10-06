import { createHash } from "node:crypto"

import db from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"
import { addDays, addMonths, parseDateOnly, toDateOnly } from "../donadores.format"
import type { RV_CAT_PREGUNTA_ELEGIBILIDAD, TipoReglaElegibilidad } from "../models/RV_CAT_PREGUNTA_ELEGIBILIDAD"

/**
 * Cuestionario de elegibilidad, editable desde el panel (RV-11).
 *
 * Sustituye a `elegibilidad.rules.ts`, que dejaba las preguntas y sus reglas
 * de descarte/diferimiento hardcodeadas a propósito, pendientes de validación
 * clínica. Esa validación sigue pendiente — lo único que cambió es que ahora
 * se edita desde `rv_cat_pregunta_elegibilidad` (permiso `elegibilidad:config`)
 * en vez de por un despliegue de código.
 *
 * **La versión del cuestionario ya no es una constante que alguien deba
 * recordar subir.** Se calcula como un hash del contenido vigente que decide
 * el resultado de una evaluación (clave, tipo de regla, motivo o periodo):
 * cualquier cambio real produce una versión distinta sola. Cambiar solo la
 * redacción de una pregunta (`texto`) NO cambia la versión a propósito: no
 * altera qué se descarta ni por cuánto tiempo, así que no hace falta que el
 * histórico lo distinga.
 */

export interface PreguntaElegibilidad {
	clave: string
	texto: string
	seccion: string
	requiereFecha: boolean
	porConfirmar: boolean
}

export interface Actor {
	id: number
	nombre?: string | null
	ip?: string | null
}

const TTL_MS = 30 * 1000
let cache: RV_CAT_PREGUNTA_ELEGIBILIDAD[] | null = null
let cacheExpira = 0

async function cargar(): Promise<RV_CAT_PREGUNTA_ELEGIBILIDAD[]> {
	if (cache && Date.now() < cacheExpira) return cache

	cache = await db.RV_CAT_PREGUNTA_ELEGIBILIDAD.findAll({
		where: { activo: true },
		order: [["orden", "ASC"]],
		raw: true,
	})
	cacheExpira = Date.now() + TTL_MS
	return cache
}

export const invalidarCache = (): void => {
	cache = null
	cacheExpira = 0
}

/** Hash de lo que decide el resultado de una evaluación. Es la "versión" del cuestionario. */
function calcularVersion(preguntas: RV_CAT_PREGUNTA_ELEGIBILIDAD[]): string {
	const relevante = preguntas
		.map((p) => [p.clave, p.tipo_regla, p.descripcion_descarte, p.periodo_meses, p.periodo_dias].join(":"))
		.sort()
		.join("|")
	return "v" + createHash("sha256").update(relevante).digest("hex").slice(0, 10)
}

/** El frontend público arma el formulario desde aquí: una sola fuente. */
export async function obtenerCuestionario(): Promise<{ version: string; preguntas: PreguntaElegibilidad[] }> {
	const preguntas = await cargar()
	return {
		version: calcularVersion(preguntas),
		preguntas: preguntas.map((p) => ({
			clave: p.clave,
			texto: p.texto,
			seccion: p.seccion,
			requiereFecha: p.tipo_regla === "temporal",
			porConfirmar: p.por_confirmar,
		})),
	}
}

export async function clavesVigentes(): Promise<string[]> {
	const preguntas = await cargar()
	return preguntas.map((p) => p.clave)
}

export interface ResultadoEvaluacion {
	resultado: "apto" | "no_apto_temporal" | "no_apto_permanente"
	motivos: { clave: string; descripcion: string; bloqueado_hasta?: string }[]
	bloqueado_hasta: string | null
	version_cuestionario: string
}

/**
 * Aplica las reglas vigentes a un juego de respuestas ya completo.
 *
 * Asume que quien llama (`donadores.service.ts`) ya comprobó que todas las
 * preguntas vinieron contestadas — eso depende del estado de la BASE en el
 * momento del alta, no de esta función pura.
 */
export async function evaluar(
	respuestas: Record<string, boolean>,
	fechasEvento: Record<string, string>,
): Promise<ResultadoEvaluacion> {
	const preguntas = await cargar()
	const version = calcularVersion(preguntas)
	const motivos: ResultadoEvaluacion["motivos"] = []

	// 1. Descartes permanentes primero: uno solo ya define el resultado y no
	//    tiene sentido seguir calculando fechas de diferimiento.
	for (const pregunta of preguntas) {
		if (pregunta.tipo_regla !== "permanente") continue
		if (respuestas[pregunta.clave] === true) {
			motivos.push({ clave: pregunta.clave, descripcion: pregunta.descripcion_descarte! })
		}
	}
	if (motivos.length > 0) {
		return { resultado: "no_apto_permanente", motivos, bloqueado_hasta: null, version_cuestionario: version }
	}

	// 2. Diferimientos temporales, contados desde la fecha del evento.
	const hoy = new Date()
	let bloqueoMasLejano: Date | null = null

	for (const pregunta of preguntas) {
		if (pregunta.tipo_regla !== "temporal") continue
		if (respuestas[pregunta.clave] !== true) continue

		const fechaEvento = parseDateOnly(fechasEvento[pregunta.clave])
		if (!fechaEvento) throw new Error(`Event date required: ${pregunta.clave}`)
		if (fechaEvento.getTime() > hoy.getTime()) throw new Error(`Event date in future: ${pregunta.clave}`)

		const hasta = pregunta.periodo_meses
			? addMonths(fechaEvento, pregunta.periodo_meses)
			: addDays(fechaEvento, pregunta.periodo_dias ?? 0)

		// Un evento lo bastante antiguo ya no difiere a nadie.
		if (hasta.getTime() <= hoy.getTime()) continue

		motivos.push({ clave: pregunta.clave, descripcion: pregunta.texto, bloqueado_hasta: toDateOnly(hasta) })
		if (!bloqueoMasLejano || hasta.getTime() > bloqueoMasLejano.getTime()) bloqueoMasLejano = hasta
	}

	if (bloqueoMasLejano) {
		return {
			resultado: "no_apto_temporal",
			motivos,
			bloqueado_hasta: toDateOnly(bloqueoMasLejano),
			version_cuestionario: version,
		}
	}

	return { resultado: "apto", motivos: [], bloqueado_hasta: null, version_cuestionario: version }
}

// -----------------------------------------------------------------------------
// Administración (RV-11)
// -----------------------------------------------------------------------------
// Todo bajo `elegibilidad:config`. No hay `rv_usuario_permiso`: quien no tenga
// asignado un rol con este permiso simplemente no ve la sección.

const RE_CLAVE = /^[a-z][a-z0-9_]{1,49}$/

interface DatosPregunta {
	clave: string
	texto: string
	seccion: string
	tipoRegla: TipoReglaElegibilidad
	descripcionDescarte?: string | null
	periodoMeses?: number | null
	periodoDias?: number | null
	porConfirmar: boolean
	orden?: number
}

function validarRegla(datos: Pick<DatosPregunta, "tipoRegla" | "descripcionDescarte" | "periodoMeses" | "periodoDias">) {
	if (datos.tipoRegla === "permanente") {
		if (!datos.descripcionDescarte?.trim()) throw new Error("Descarte description required")
		if (datos.periodoMeses || datos.periodoDias) throw new Error("Permanent cannot have period")
	} else {
		if (datos.descripcionDescarte) throw new Error("Temporal cannot have descarte description")
		const meses = datos.periodoMeses ?? null
		const dias = datos.periodoDias ?? null
		if ((meses && dias) || (!meses && !dias)) throw new Error("Temporal requires exactly one period")
		if ((meses ?? 0) < 0 || (dias ?? 0) < 0) throw new Error("Period must be positive")
	}
}

/** Todas las preguntas (activas e inactivas), para la pantalla de administración. */
export async function listarAdmin() {
	return db.RV_CAT_PREGUNTA_ELEGIBILIDAD.findAll({
		order: [["orden", "ASC"]],
		raw: true,
	})
}

export async function crear(datos: DatosPregunta, actor: Actor) {
	const clave = datos.clave.trim().toLowerCase()
	const texto = datos.texto.trim()
	const seccion = datos.seccion.trim()

	if (!RE_CLAVE.test(clave)) throw new Error("Invalid clave")
	if (texto.length < 10) throw new Error("Invalid text")
	if (!seccion) throw new Error("Invalid section")
	validarRegla(datos)

	const existente = await db.RV_CAT_PREGUNTA_ELEGIBILIDAD.findOne({ where: { clave }, attributes: ["id"], raw: true })
	if (existente) throw new Error("Question already exists")

	const maxOrden = ((await db.RV_CAT_PREGUNTA_ELEGIBILIDAD.max("orden")) as number | null) ?? 0

	const creada = await db.RV_CAT_PREGUNTA_ELEGIBILIDAD.create({
		clave,
		texto,
		seccion,
		tipo_regla: datos.tipoRegla,
		descripcion_descarte: datos.tipoRegla === "permanente" ? datos.descripcionDescarte!.trim() : null,
		periodo_meses: datos.tipoRegla === "temporal" ? datos.periodoMeses || null : null,
		periodo_dias: datos.tipoRegla === "temporal" ? datos.periodoDias || null : null,
		por_confirmar: datos.porConfirmar,
		orden: datos.orden ?? maxOrden + 1,
		actualizado_por: actor.id,
	})

	invalidarCache()

	await registrarAuditoria({
		usuarioId: actor.id,
		usuarioNombre: actor.nombre,
		accion: "elegibilidad_pregunta_creada",
		entidad: "rv_cat_pregunta_elegibilidad",
		entidadId: creada.id,
		datosDespues: { clave, texto, tipo_regla: datos.tipoRegla },
		ip: actor.ip,
	})

	return creada.get({ plain: true })
}

export async function actualizar(id: number, cambios: Partial<DatosPregunta> & { activo?: boolean }, actor: Actor) {
	const pregunta = await db.RV_CAT_PREGUNTA_ELEGIBILIDAD.findByPk(id)
	if (!pregunta) throw new Error("Question not found")

	const antes = pregunta.get({ plain: true })
	const nuevoTipo = cambios.tipoRegla ?? pregunta.tipo_regla

	const datosAValidar = {
		tipoRegla: nuevoTipo,
		descripcionDescarte:
			cambios.descripcionDescarte !== undefined ? cambios.descripcionDescarte : pregunta.descripcion_descarte,
		periodoMeses: cambios.periodoMeses !== undefined ? cambios.periodoMeses : pregunta.periodo_meses,
		periodoDias: cambios.periodoDias !== undefined ? cambios.periodoDias : pregunta.periodo_dias,
	}
	// Si cambia el tipo de regla, los campos del tipo anterior no se arrastran:
	// una pregunta que pasa de "permanente" a "temporal" no debe conservar un
	// motivo de descarte fantasma, ni al revés un periodo que ya no aplica.
	if (cambios.tipoRegla && cambios.tipoRegla !== pregunta.tipo_regla) {
		datosAValidar.descripcionDescarte = cambios.descripcionDescarte ?? null
		datosAValidar.periodoMeses = cambios.periodoMeses ?? null
		datosAValidar.periodoDias = cambios.periodoDias ?? null
	}
	validarRegla(datosAValidar)

	const actualizados: Record<string, unknown> = { actualizado_por: actor.id }
	if (cambios.texto !== undefined) {
		const texto = cambios.texto.trim()
		if (texto.length < 10) throw new Error("Invalid text")
		actualizados.texto = texto
	}
	if (cambios.seccion !== undefined) {
		if (!cambios.seccion.trim()) throw new Error("Invalid section")
		actualizados.seccion = cambios.seccion.trim()
	}
	if (cambios.porConfirmar !== undefined) actualizados.por_confirmar = cambios.porConfirmar
	if (cambios.orden !== undefined) actualizados.orden = cambios.orden
	if (cambios.activo !== undefined) actualizados.activo = cambios.activo
	actualizados.tipo_regla = datosAValidar.tipoRegla
	actualizados.descripcion_descarte =
		datosAValidar.tipoRegla === "permanente" ? datosAValidar.descripcionDescarte?.trim() || null : null
	actualizados.periodo_meses = datosAValidar.tipoRegla === "temporal" ? datosAValidar.periodoMeses || null : null
	actualizados.periodo_dias = datosAValidar.tipoRegla === "temporal" ? datosAValidar.periodoDias || null : null

	await pregunta.update(actualizados)
	invalidarCache()

	await registrarAuditoria({
		usuarioId: actor.id,
		usuarioNombre: actor.nombre,
		accion: "elegibilidad_pregunta_actualizada",
		entidad: "rv_cat_pregunta_elegibilidad",
		entidadId: id,
		datosAntes: antes,
		datosDespues: pregunta.get({ plain: true }),
		ip: actor.ip,
	})

	return pregunta.get({ plain: true })
}

/**
 * Baja lógica: deja de presentarse en el formulario público, pero el
 * histórico de quien ya la contestó (`rv_elegibilidad.respuestas`, JSON) sigue
 * intacto y legible.
 */
export async function eliminar(id: number, actor: Actor) {
	const pregunta = await db.RV_CAT_PREGUNTA_ELEGIBILIDAD.findByPk(id)
	if (!pregunta) throw new Error("Question not found")

	await pregunta.destroy()
	invalidarCache()

	await registrarAuditoria({
		usuarioId: actor.id,
		usuarioNombre: actor.nombre,
		accion: "elegibilidad_pregunta_eliminada",
		entidad: "rv_cat_pregunta_elegibilidad",
		entidadId: id,
		datosAntes: { clave: pregunta.clave, texto: pregunta.texto },
		ip: actor.ip,
	})

	return { eliminado: true }
}

/** Reordena el cuestionario completo: `ordenes` es un arreglo de {id, orden}. */
export async function reordenar(ordenes: { id: number; orden: number }[], actor: Actor) {
	await Promise.all(
		ordenes.map(({ id, orden }) =>
			db.RV_CAT_PREGUNTA_ELEGIBILIDAD.update({ orden, actualizado_por: actor.id }, { where: { id } }),
		),
	)
	invalidarCache()

	await registrarAuditoria({
		usuarioId: actor.id,
		usuarioNombre: actor.nombre,
		accion: "elegibilidad_preguntas_reordenadas",
		entidad: "rv_cat_pregunta_elegibilidad",
		datosDespues: { ordenes },
		ip: actor.ip,
	})

	return { actualizado: true }
}
