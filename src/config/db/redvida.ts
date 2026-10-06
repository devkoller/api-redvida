import { Sequelize } from "sequelize"

import { environment } from "@/config/environment"
import { registrarParseoJsonRaw } from "./columnas"
import { DB, initModels } from "./initModels/redvida.models"

/**
 * Instancia única de Sequelize contra SQL Server (base `Hcg_Cgi`, tablas `rv_*`).
 *
 * El esquema lo crean las migraciones de `migrations/` (`pnpm db:migrate`), no
 * `sync()`: los índices filtrados, los triggers de inmutabilidad y la cascada
 * de revocación no se pueden expresar de forma fiel desde el modelo. `sync()`
 * **no debe llamarse nunca** contra esta base: es compartida con SIGMA.
 *
 * `hasTrigger: true` es obligatorio: casi todas las tablas tienen triggers
 * (updatedAt, inmutabilidad, cascadas) y SQL Server rechaza el
 * `INSERT ... OUTPUT INSERTED` que Sequelize usa por omisión contra una tabla
 * con triggers habilitados. Con la opción usa `OUTPUT ... INTO` una variable.
 */
const _db = new Sequelize(
	environment.db.database,
	environment.db.user,
	environment.db.password,
	{
		host: environment.db.host,
		port: environment.db.port,
		dialect: environment.db.dialect,
		logging: environment.db.logging ? (sql: string) => console.log("[sql]", sql) : false,
		timezone: environment.db.timezone,
		pool: { max: 10, min: 0, acquire: 60000, idle: 10000 },
		define: {
			schema: environment.db.schema,
			freezeTableName: true,
			hasTrigger: true,
		},
		dialectOptions: {
			options: {
				encrypt: environment.db.encrypt,
				trustServerCertificate: true,
				requestTimeout: 60000,
				// Con `useUTC: true` (el default de tedious) un `date` de SQL Server
				// llega como medianoche UTC y, leído con getters locales (UTC-6),
				// retrocede un día: `fecha_nacimiento` saldría 24 horas antes.
				// Los timestamps son `datetimeoffset`, que no dependen de esta opción.
				useUTC: false,
			},
		},
	},
)

const modelos = initModels(_db)
registrarParseoJsonRaw(_db)

const db: DB & { sequelize: Sequelize; Sequelize: typeof Sequelize } = {
	...modelos,
	sequelize: _db,
	Sequelize,
}

/**
 * Comprueba la conexión al arrancar. Devuelve `false` en vez de lanzar para
 * que `server.ts` decida qué hacer con un log claro.
 */
export async function authenticate(): Promise<boolean> {
	try {
		await _db.authenticate()
		console.log("[db] conectado", {
			host: environment.db.host,
			port: environment.db.port,
			database: environment.db.database,
			user: environment.db.user,
			schema: environment.db.schema,
		})
		return true
	} catch (error) {
		console.error("[db.error] no fue posible conectar", {
			host: environment.db.host,
			port: environment.db.port,
			database: environment.db.database,
			user: environment.db.user,
			message: error instanceof Error ? error.message : error,
		})
		return false
	}
}

export { _db as sequelize }
export default db
