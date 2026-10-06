#!/usr/bin/env node
/**
 * Ejecuta SQL contra la base de RedVida (lee el .env del proyecto).
 * Sustituye a `psql` en los scripts de docs/api y sirve para consultas a mano.
 *
 *   node scripts/sql.js "SELECT COUNT(*) FROM rv_donador"
 *   node scripts/sql.js -t "SELECT ..."   solo valores, separados por |  (como psql -tA)
 *   node scripts/sql.js -q "UPDATE ..."   sin salida
 *   node scripts/sql.js -x "SELECT ..."   una línea por columna
 *
 * Si la sentencia falla imprime el error en la salida estándar y termina con 1.
 */
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const sql = require("mssql")

const args = process.argv.slice(2)
const flags = args.filter((a) => /^-[tqx]$/.test(a))
const consulta = args.filter((a) => !/^-[tqx]$/.test(a)).join(" ")
const solo = flags.includes("-t")
const callado = flags.includes("-q")
const vertical = flags.includes("-x")

const texto = (v) =>
	v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "boolean" ? (v ? "1" : "0") : String(v)

async function main() {
	if (!consulta) throw new Error("uso: sql.js [-t|-q|-x] \"SENTENCIA\"")
	const pool = await new sql.ConnectionPool({
		server: process.env.DB_HOST,
		port: Number(process.env.DB_PORT || 1433),
		user: process.env.DB_USER,
		password: process.env.DB_PASSWORD,
		database: process.env.DB_NAME,
		options: { encrypt: false, trustServerCertificate: true, useUTC: false },
	}).connect()
	try {
		const { recordsets, rowsAffected } = await pool.request().batch(consulta)
		if (callado) return
		const filas = recordsets.length ? recordsets[recordsets.length - 1] : []
		if (!recordsets.length) return console.log(`(${rowsAffected.reduce((a, b) => a + b, 0)} filas afectadas)`)
		const cols = Object.keys(filas.columns || {})
		if (solo) return filas.forEach((f) => console.log(cols.map((c) => texto(f[c])).join("|")))
		if (vertical) {
			return filas.forEach((f, i) => {
				console.log(`-[ ${i + 1} ]-`)
				cols.forEach((c) => console.log(`${c.padEnd(18)}| ${texto(f[c])}`))
			})
		}
		const ancho = cols.map((c) => Math.max(c.length, ...filas.map((f) => texto(f[c]).length)))
		console.log(cols.map((c, i) => c.padEnd(ancho[i])).join(" | "))
		console.log(ancho.map((a) => "-".repeat(a)).join("-+-"))
		filas.forEach((f) => console.log(cols.map((c, i) => texto(f[c]).padEnd(ancho[i])).join(" | ")))
		console.log(`(${filas.length} ${filas.length === 1 ? "fila" : "filas"})`)
	} finally {
		await pool.close()
	}
}

main().catch((e) => {
	console.log(`ERROR: ${e.message}`)
	process.exit(1)
})
