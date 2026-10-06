/**
 * Contrasta los modelos Sequelize contra el esquema real de la base.
 *
 *   pnpm verify:models
 *
 * Existe porque el esquema es la fuente de verdad (lo crean las migraciones de `migrations/`,
 * no `sync()`), así que nada garantiza por sí solo que un modelo siga
 * coincidiendo con su tabla. Un `field` mal escrito no falla en `typecheck`:
 * falla en producción, la primera vez que alguien consulta esa columna.
 *
 * Compara nombres de columna en ambos sentidos y verifica que no haya tablas
 * `rv_*` sin modelo.
 */
import { QueryTypes } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { environment } from "@/config/environment"

type Col = { table_name: string; column_name: string }

/**
 * Tablas inmutables: el trigger de la base bloquea todo UPDATE, así que sus
 * modelos van con `updatedAt: false` y `paranoid: false`. Las columnas existen
 * en el DDL por uniformidad de esquema pero nunca cambian de valor, y mapearlas
 * haría que Sequelize intentara escribirlas. No es una discrepancia.
 */
const COLUMNAS_NO_MAPEADAS: Record<string, string[]> = {
	rv_consentimiento: ["updatedAt", "deletedAt"],
	rv_auditoria: ["updatedAt", "deletedAt"],
	rv_revelacion: ["updatedAt", "deletedAt"],
}

async function main(): Promise<void> {
	const columnas = await sequelize.query<Col>(
		`SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
		   FROM INFORMATION_SCHEMA.COLUMNS
		  WHERE TABLE_SCHEMA = :esquema`,
		{ type: QueryTypes.SELECT, replacements: { esquema: environment.db.schema } },
	)

	const porTabla = new Map<string, Set<string>>()
	for (const columna of columnas) {
		if (!porTabla.has(columna.table_name)) porTabla.set(columna.table_name, new Set())
		porTabla.get(columna.table_name)!.add(columna.column_name)
	}

	const modelos = Object.entries(db).filter(([clave]) => clave.startsWith("RV_")) as [
		string,
		any,
	][]
	const tablasCubiertas = new Set<string>()
	let fallos = 0

	for (const [nombre, modelo] of modelos) {
		const tabla = modelo.getTableName()
		const nombreTabla: string = typeof tabla === "string" ? tabla : tabla.tableName
		tablasCubiertas.add(nombreTabla)

		const enBd = porTabla.get(nombreTabla)
		if (!enBd) {
			console.error(`✗ ${nombre}: la tabla ${nombreTabla} no existe en la base`)
			fallos++
			continue
		}

		const enModelo = new Set<string>(
			Object.values(modelo.getAttributes()).map((attr: any) => attr.field as string),
		)
		const exentas = COLUMNAS_NO_MAPEADAS[nombreTabla] || []

		const sobran = [...enModelo].filter((col) => !enBd.has(col))
		const faltan = [...enBd].filter((col) => !enModelo.has(col) && !exentas.includes(col))

		if (sobran.length || faltan.length) {
			fallos++
			console.error(`✗ ${nombre} (${nombreTabla})`)
			if (sobran.length) console.error(`    en el modelo pero no en la BD: ${sobran.join(", ")}`)
			if (faltan.length) console.error(`    en la BD pero no en el modelo: ${faltan.join(", ")}`)
			continue
		}

		const nota = exentas.length ? ` (+${exentas.length} no mapeadas: inmutable)` : ""
		console.log(`✓ ${nombre.padEnd(30)} ${nombreTabla} — ${enModelo.size} columnas${nota}`)
	}

	// `rv_schema_migrations` es de control del ejecutor de migraciones: no lleva modelo.
	// `rv_retencion_ejecucion` la maneja `retencion.service.ts` solo con SQL directo, a propósito.
	const SIN_MODELO = ["rv_schema_migrations", "rv_retencion_ejecucion"]
	const tablasBd = [...porTabla.keys()].filter(
		(tabla) => tabla.startsWith("rv_") && !SIN_MODELO.includes(tabla),
	)
	const sinModelo = tablasBd.filter((tabla) => !tablasCubiertas.has(tabla))
	if (sinModelo.length) {
		fallos++
		console.error(`✗ tablas sin modelo: ${sinModelo.join(", ")}`)
	}

	console.log(
		`\n${modelos.length} modelos · ${tablasBd.length} tablas rv_* · ${
			fallos === 0 ? "sin discrepancias" : `${fallos} discrepancias`
		}`,
	)

	await sequelize.close()
	process.exit(fallos === 0 ? 0 : 1)
}

main().catch((error) => {
	console.error("[verify:models] error:", error instanceof Error ? error.message : error)
	process.exit(1)
})
