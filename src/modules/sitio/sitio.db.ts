import { QueryTypes, type Transaction } from "sequelize"

import { sequelize } from "@/config/db/redvida"

/**
 * Acceso a la base del constructor del sitio. Consultas crudas con replacements
 * (nunca concatenación), como en Micrositios de SIGMA, de donde viene este
 * módulo. Las tablas rv_sitio_* son paranoid: toda lectura filtra
 * `deletedAt IS NULL`; las versiones y la bitácora son de solo inserción.
 */
type Valores = Record<string, unknown>

export async function consultar<T>(sql: string, valores: Valores = {}, transaction?: Transaction): Promise<T[]> {
	return (await sequelize.query(sql, { replacements: valores, type: QueryTypes.SELECT, transaction })) as T[]
}

export async function consultarUno<T>(sql: string, valores: Valores = {}, transaction?: Transaction): Promise<T | undefined> {
	return (await consultar<T>(sql, valores, transaction))[0]
}

/** INSERT/UPDATE/DELETE sin filas de regreso. */
export async function ejecutar(sql: string, valores: Valores = {}, transaction?: Transaction): Promise<void> {
	await sequelize.query(sql, { replacements: valores, transaction })
}

/** INSERT … OUTPUT INSERTED.id: devuelve el id generado. */
export async function insertar(sql: string, valores: Valores, transaction?: Transaction): Promise<number> {
	const fila = await consultarUno<{ id: number }>(sql, valores, transaction)
	if (!fila) throw new Error("El INSERT no devolvió id (¿falta OUTPUT INSERTED.id?).")
	return Number(fila.id)
}

export function enTransaccion<T>(fn: (t: Transaction) => Promise<T>): Promise<T> {
	return sequelize.transaction(fn)
}

/** ¿El error es una violación de índice único (2601) o PK (2627) de SQL Server? */
export function esDuplicado(error: unknown): boolean {
	const e = error as { parent?: { number?: number }; original?: { number?: number } } | null
	const n = e?.parent?.number ?? e?.original?.number
	return n === 2601 || n === 2627
}

/**
 * Fecha de la BD a ISO local sin zona (`2026-11-21T10:30:00`), que es lo que
 * esperan las pantallas portadas. Las columnas son datetimeoffset: el driver
 * entrega el instante exacto y aquí se expresa en la hora del servidor.
 */
export function fechaIso(valor: unknown): string | null {
	if (valor === null || valor === undefined) return null
	const d = valor instanceof Date ? valor : new Date(String(valor))
	if (Number.isNaN(d.getTime())) return null
	const p = (n: number) => String(n).padStart(2, "0")
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
