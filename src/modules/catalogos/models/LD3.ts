import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * `hcg_produccion.dbo.ld3` — municipios. Generado con sequelize-auto y adaptado
 * al estilo del repo. Solo lectura.
 */
export interface LD3Attributes {
	codigo_ld3: number
	codigo_ld2?: number | null
	nombre_ld3?: string | null
	/** Clave INEGI del municipio dentro del estado */
	cod_oficial_ld3?: string | null
}

export type LD3CreationAttributes = Optional<
	LD3Attributes,
	"codigo_ld2" | "nombre_ld3" | "cod_oficial_ld3"
>

export class LD3 extends Model<LD3Attributes, LD3CreationAttributes> implements LD3Attributes {
	declare codigo_ld3: number
	declare codigo_ld2: number | null
	declare nombre_ld3: string | null
	declare cod_oficial_ld3: string | null

	static initModel(sequelize: Sequelize.Sequelize): typeof LD3 {
		return LD3.init(
			{
				codigo_ld3: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
				codigo_ld2: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "ld2", key: "codigo_ld2" },
				},
				nombre_ld3: { type: DataTypes.STRING(255), allowNull: true },
				cod_oficial_ld3: { type: DataTypes.STRING(5), allowNull: true },
			},
			{ sequelize, tableName: "ld3", schema: "dbo", timestamps: false },
		)
	}

	static associate(db: any): void {
		LD3.belongsTo(db.LD2, { foreignKey: "codigo_ld2", as: "estado" })
	}
}

export default LD3
