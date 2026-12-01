#!/usr/bin/env node
/**
 * Ejecutor de migraciones SQL de RedVida sobre SQL Server.
 *
 * Aplica, en orden numérico, los archivos de `migrations/NNN_*.sql` que todavía
 * no consten en la tabla `dbo.rv_schema_migrations`. Convención de Sigma: el
 * esquema cambia SOLO por migración SQL numerada, nunca con `sync()`.
 *
 *   node scripts/db-migrate.js              aplica las pendientes
 *   node scripts/db-migrate.js --status     lista aplicadas y pendientes
 *   node scripts/db-migrate.js --dry-run    ejecuta todo y hace ROLLBACK (valida el DDL)
 *   node scripts/db-migrate.js --solo=025_x.sql   aplica SOLO ese archivo (si está pendiente)
 *   node scripts/db-migrate.js --marcar=024_x.sql registra como aplicado un archivo que se
 *                                           corrió a mano (SSMS), SIN ejecutarlo
 *   node scripts/db-migrate.js --reset --confirm=<NombreBase>
 *                                           borra SOLO los objetos rv_* / vw_rv_* de dbo
 *
 * Cada archivo corre en una sola transacción: si algo falla, no queda nada a
 * medias. El archivo se divide en lotes por las líneas `GO` (igual que sqlcmd).
 *
 * La base es compartida con Sigma (Hcg_Cgi): esta herramienta solo toca objetos
 * con prefijo `rv_` y nunca hace DROP de nada que no lo tenga.
 */
require("dotenv").config()
const fs = require("fs")
const path = require("path")
const sql = require("mssql")

const DIR = path.resolve(__dirname, "../migrations")
const TABLA = "rv_schema_migrations"

const args = process.argv.slice(2)
const soloEstado = args.includes("--status")
const dryRun = args.includes("--dry-run")
const reset = args.includes("--reset")
const confirmar = (args.find((a) => a.startsWith("--confirm=")) || "").split("=")[1]
const valor = (nombre) => (args.find((a) => a.startsWith(`--${nombre}=`)) || "").slice(nombre.length + 3)
const solo = valor("solo")
const marcar = valor("marcar")

const config = {
	server: process.env.DB_HOST || "localhost",
	port: Number(process.env.DB_PORT || 1433),
	user: process.env.DB_USER,
	password: process.env.DB_PASSWORD,
	database: process.env.DB_NAME,
	requestTimeout: 120000,
	pool: { max: 1, min: 1 },
	options: { encrypt: false, trustServerCertificate: true },
}

const archivos = () =>
	fs
		.readdirSync(DIR)
		.filter((f) => /^\d{3}_.+\.sql$/.test(f))
		.sort()

/** Divide por líneas `GO` y descarta lotes vacíos. */
const lotes = (texto) =>
	texto
		.split(/^\s*GO\s*$/gim)
		.map((l) => l.trim())
		.filter(Boolean)

async function aplicadas(pool) {
	await pool.request().batch(`
		IF OBJECT_ID('dbo.${TABLA}', 'U') IS NULL
			CREATE TABLE dbo.${TABLA} (
				nombre     nvarchar(200) NOT NULL PRIMARY KEY,
				aplicada   datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET()
			)`)
	const { recordset } = await pool.request().query(`SELECT nombre FROM dbo.${TABLA}`)
	return new Set(recordset.map((r) => r.nombre))
}

/** Ejecuta los lotes de un archivo dentro de la transacción recibida. */
async function ejecutarArchivo(tx, archivo) {
	const texto = fs.readFileSync(path.join(DIR, archivo), "utf8")
	let n = 0
	for (const lote of lotes(texto)) {
		n++
		try {
			await tx.request().batch(lote)
		} catch (error) {
			throw new Error(`${archivo}, lote ${n}: ${error.message}\n--- inicio del lote ---\n${lote.slice(0, 400)}`)
		}
	}
}

/** Los índices filtrados y los triggers exigen estas opciones al crearse. */
const preparar = (tx) =>
	tx.request().batch("SET QUOTED_IDENTIFIER ON; SET ANSI_NULLS ON; SET XACT_ABORT ON")

/** Cada archivo, su propia transacción: si falla, no queda nada a medias. */
async function aplicar(pool, archivo) {
	const tx = new sql.Transaction(pool)
	await tx.begin()
	try {
		await preparar(tx)
		await ejecutarArchivo(tx, archivo)
		await tx
			.request()
			.input("n", sql.NVarChar(200), archivo)
			.query(`INSERT INTO dbo.${TABLA} (nombre) VALUES (@n)`)
		await tx.commit()
		console.log(`[db:migrate] ${archivo} ... ok`)
	} catch (error) {
		try {
			await tx.rollback()
		} catch {
			/* la transacción ya pudo haberse cerrado */
		}
		throw error
	}
}

/** Todas las pendientes en UNA transacción que siempre se deshace: valida el DDL sin dejar rastro. */
async function simular(pool, pendientes) {
	const tx = new sql.Transaction(pool)
	await tx.begin()
	try {
		await preparar(tx)
		for (const f of pendientes) {
			await ejecutarArchivo(tx, f)
			console.log(`[db:migrate] ${f} ... ok (dry-run)`)
		}
	} finally {
		try {
			await tx.rollback()
		} catch {
			/* un trigger pudo haber cerrado la transacción */
		}
	}
	console.log("[db:migrate] dry-run terminado: todo se deshizo")
}

/** Borra únicamente objetos rv_* / vw_rv_* de dbo. Pide confirmar el nombre de la base. */
async function resetear(pool) {
	if (confirmar !== config.database) {
		throw new Error(
			`--reset borra todas las tablas rv_* de "${config.database}". Repite con --confirm=${config.database}`,
		)
	}
	console.warn(`[db:migrate] --reset: se eliminarán los objetos rv_* de ${config.server}/${config.database}`)
	await pool.request().batch(`
		DECLARE @s nvarchar(max) = N'';
		SELECT @s += N'DROP VIEW dbo.' + QUOTENAME(name) + N';' FROM sys.views
		 WHERE schema_id = SCHEMA_ID('dbo') AND name LIKE 'vw[_]rv[_]%';
		SELECT @s += N'ALTER TABLE dbo.' + QUOTENAME(OBJECT_NAME(parent_object_id)) + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';'
		  FROM sys.foreign_keys
		 WHERE schema_id = SCHEMA_ID('dbo') AND OBJECT_NAME(parent_object_id) LIKE 'rv[_]%';
		SELECT @s += N'DROP TABLE dbo.' + QUOTENAME(name) + N';' FROM sys.tables
		 WHERE schema_id = SCHEMA_ID('dbo') AND name LIKE 'rv[_]%';
		EXEC sp_executesql @s;`)
	console.log("[db:migrate] objetos rv_* eliminados")
}

async function main() {
	if (!config.user || !config.database) throw new Error("Faltan DB_USER / DB_NAME en el .env")
	const pool = await new sql.ConnectionPool(config).connect()
	try {
		console.log(`[db:migrate] ${config.server}:${config.port}/${config.database} como ${config.user}`)
		if (reset) await resetear(pool)

		const hechas = await aplicadas(pool)
		const pendientes = archivos().filter((f) => !hechas.has(f))

		if (soloEstado) {
			for (const f of archivos()) console.log(`  ${hechas.has(f) ? "aplicada " : "PENDIENTE"}  ${f}`)
			return
		}
		for (const nombre of [solo, marcar].filter(Boolean)) {
			if (!archivos().includes(nombre)) throw new Error(`No existe migrations/${nombre}`)
		}
		if (marcar) {
			if (hechas.has(marcar)) return console.log(`[db:migrate] ${marcar} ya estaba registrada`)
			await pool.request().input("n", sql.NVarChar(200), marcar).query(`INSERT INTO dbo.${TABLA} (nombre) VALUES (@n)`)
			return console.log(`[db:migrate] ${marcar} registrada como aplicada (no se ejecutó)`)
		}
		if (solo) {
			if (hechas.has(solo)) return console.log(`[db:migrate] ${solo} ya estaba aplicada`)
			return dryRun ? await simular(pool, [solo]) : await aplicar(pool, solo)
		}
		if (!pendientes.length) return console.log("[db:migrate] al día, nada que aplicar")

		if (dryRun) return await simular(pool, pendientes)
		for (const f of pendientes) await aplicar(pool, f)

		const { recordset } = await pool
			.request()
			.query(
				"SELECT COUNT(*) AS n FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo') AND name LIKE 'rv[_]%' AND name <> '" +
					TABLA +
					"'",
			)
		console.log(`[db:migrate] listo — ${recordset[0].n} tablas rv_* en dbo`)
	} finally {
		await pool.close()
	}
}

main().catch((error) => {
	console.error("[db:migrate] error:", error.message)
	process.exit(1)
})
