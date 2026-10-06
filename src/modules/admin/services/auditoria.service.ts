import { Op, type WhereOptions } from "sequelize"

import db from "@/config/db/redvida"

/**
 * Consulta de la bitácora de auditoría (RV-8.5).
 *
 * La tabla es de solo lectura para la aplicación: `fn_bloquear_modificacion()`
 * rechaza UPDATE y DELETE por trigger, y el rol `redvida_app` tampoco tiene esos
 * privilegios. Aquí, en consecuencia, no hay más que lectura y exportación.
 */

export interface FiltrosAuditoria {
	usuarioId?: number
	accion?: string
	entidad?: string
	entidadId?: string
	desde?: string
	hasta?: string
	/** Búsqueda libre sobre el nombre del usuario y la ruta. */
	texto?: string
	pagina?: number
	porPagina?: number
}

const construirWhere = (filtros: FiltrosAuditoria): WhereOptions => {
	const where: Record<string, unknown> = {}

	if (filtros.usuarioId) where.usuario_id = filtros.usuarioId
	if (filtros.accion) where.accion = filtros.accion
	if (filtros.entidad) where.entidad = filtros.entidad
	if (filtros.entidadId) where.entidad_id = filtros.entidadId

	if (filtros.desde || filtros.hasta) {
		const rango: Record<symbol, Date> = {}
		if (filtros.desde) rango[Op.gte] = new Date(`${filtros.desde}T00:00:00`)
		// `hasta` es inclusivo: quien filtra «hasta el 5» espera ver el día 5
		// completo, no hasta su medianoche inicial.
		if (filtros.hasta) rango[Op.lte] = new Date(`${filtros.hasta}T23:59:59.999`)
		where.createdAt = rango
	}

	if (filtros.texto) {
		// La collation de la base es insensible a mayúsculas, así que `like`
		// cubre lo que en PostgreSQL requería `iLike`. En T-SQL `[`, `%` y `_` son
		// comodines: se escapan entre corchetes para que el texto se busque literal.
		const literal = filtros.texto.replace(/[[\]%_]/g, (c) => (c === "]" ? "]" : `[${c}]`))
		const patron = `%${literal}%`
		where[Op.or as unknown as string] = [
			{ usuario_nombre: { [Op.like]: patron } },
			{ ruta: { [Op.like]: patron } },
			{ entidad_id: { [Op.like]: patron } },
		]
	}

	return where as WhereOptions
}

export async function listar(filtros: FiltrosAuditoria) {
	const pagina = Math.max(1, filtros.pagina ?? 1)
	const porPagina = Math.min(200, Math.max(1, filtros.porPagina ?? 50))

	const { rows, count } = await db.RV_AUDITORIA.findAndCountAll({
		where: construirWhere(filtros),
		order: [["id", "DESC"]],
		limit: porPagina,
		offset: (pagina - 1) * porPagina,
		raw: true,
	})

	return {
		eventos: rows,
		total: count,
		pagina,
		por_pagina: porPagina,
		total_paginas: Math.ceil(count / porPagina),
	}
}

/**
 * Valores presentes en la bitácora, para alimentar los desplegables del visor.
 *
 * Salen de los datos reales y no de una lista fija: así el filtro nunca ofrece
 * una acción que nadie ha ejecutado ni omite una que se añadió después.
 */
export async function facetas() {
	const [acciones, entidades, usuarios] = await Promise.all([
		db.RV_AUDITORIA.findAll({
			attributes: [
				"accion",
				[db.RV_AUDITORIA.sequelize!.fn("count", "*"), "total"],
			],
			group: ["accion"],
			order: [["accion", "ASC"]],
			raw: true,
		}),
		db.RV_AUDITORIA.findAll({
			attributes: ["entidad"],
			group: ["entidad"],
			order: [["entidad", "ASC"]],
			raw: true,
		}),
		db.RV_AUDITORIA.findAll({
			attributes: ["usuario_id", "usuario_nombre"],
			where: { usuario_id: { [Op.ne]: null } },
			group: ["usuario_id", "usuario_nombre"],
			order: [["usuario_nombre", "ASC"]],
			raw: true,
		}),
	])

	return {
		acciones: acciones as unknown as { accion: string; total: string }[],
		entidades: (entidades as unknown as { entidad: string }[]).map((f) => f.entidad),
		usuarios: usuarios as unknown as { usuario_id: number; usuario_nombre: string }[],
	}
}

/**
 * Exportación a CSV.
 *
 * Sin paginar pero con tope: una bitácora de un año puede tener millones de
 * filas y armar el CSV entero en memoria tumbaría el proceso. Si el corte se
 * alcanza, el consumidor recibe el aviso y debe acotar el rango de fechas.
 */
const TOPE_EXPORTACION = 50_000

export async function exportar(filtros: FiltrosAuditoria) {
	const filas = await db.RV_AUDITORIA.findAll({
		where: construirWhere(filtros),
		order: [["id", "DESC"]],
		limit: TOPE_EXPORTACION + 1,
		raw: true,
	})

	const truncado = filas.length > TOPE_EXPORTACION
	const eventos = truncado ? filas.slice(0, TOPE_EXPORTACION) : filas

	const columnas = [
		"id",
		"fecha",
		"usuario_id",
		"usuario",
		"accion",
		"entidad",
		"entidad_id",
		"ip",
		"metodo",
		"ruta",
		"datos_antes",
		"datos_despues",
	]

	const lineas = [columnas.join(",")]
	for (const evento of eventos as unknown as Record<string, unknown>[]) {
		lineas.push(
			[
				evento.id,
				(evento.createdAt as Date)?.toISOString(),
				evento.usuario_id,
				evento.usuario_nombre,
				evento.accion,
				evento.entidad,
				evento.entidad_id,
				evento.ip,
				evento.metodo_http,
				evento.ruta,
				evento.datos_antes ? JSON.stringify(evento.datos_antes) : "",
				evento.datos_despues ? JSON.stringify(evento.datos_despues) : "",
			]
				.map(escaparCsv)
				.join(","),
		)
	}

	return { csv: lineas.join("\n"), filas: eventos.length, truncado, tope: TOPE_EXPORTACION }
}

/**
 * Escapa un valor para CSV.
 *
 * El prefijo con comilla simple ante `= + - @` evita la inyección de fórmulas:
 * una celda que empiece por `=` la ejecuta Excel al abrir el archivo, y la
 * bitácora contiene texto que en su día vino de fuera.
 */
const escaparCsv = (valor: unknown): string => {
	if (valor === null || valor === undefined) return ""

	let texto = String(valor)
	if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`

	return /[",\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

export default { listar, facetas, exportar }
