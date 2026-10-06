import { Sequelize } from "sequelize"

import { environment } from "@/config/environment"
import { LD1 } from "@/modules/catalogos/models/LD1"
import { LD2 } from "@/modules/catalogos/models/LD2"
import { LD3 } from "@/modules/catalogos/models/LD3"

/**
 * Conexión de **solo lectura** a `hcg_produccion` para los catálogos
 * geográficos (`ld1` países, `ld2` estados, `ld3` municipios).
 *
 * Es una instancia aparte de la de `redvida.ts`: Sequelize ata cada instancia a
 * una base, y un nombre de tres partes (`hcg_produccion.dbo.ld1`) no se puede
 * expresar como `schema` sin que SQL Server lo trate como un solo
 * identificador. Los modelos solo se consultan; nada escribe aquí.
 */
const _produccion = new Sequelize(
	environment.dbProduccion.database,
	environment.db.user,
	environment.db.password,
	{
		host: environment.db.host,
		port: environment.db.port,
		dialect: environment.db.dialect,
		logging: environment.db.logging ? (sql: string) => console.log("[sql:prod]", sql) : false,
		pool: { max: 5, min: 0, acquire: 60000, idle: 10000 },
		define: { schema: "dbo", freezeTableName: true },
		dialectOptions: {
			options: {
				encrypt: environment.db.encrypt,
				trustServerCertificate: true,
				requestTimeout: 60000,
			},
		},
	},
)

const produccion = {
	LD1: LD1.initModel(_produccion),
	LD2: LD2.initModel(_produccion),
	LD3: LD3.initModel(_produccion),
}

LD1.associate(produccion)
LD2.associate(produccion)
LD3.associate(produccion)

export { _produccion as sequelizeProduccion }
export default produccion
