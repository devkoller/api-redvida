import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * `hcg_produccion.dbo.ld2` — estados. Generado con sequelize-auto y adaptado al
 * estilo del repo. Solo lectura.
 */
export interface LD2Attributes {
	codigo_ld2: number
	codigo_ld1?: number | null
	nombre_ld2?: string | null
	/** Clave INEGI para México */
	cod_oficial_ld2?: string | null
}

export type LD2CreationAttributes = Optional<
	LD2Attributes,
	"codigo_ld1" | "nombre_ld2" | "cod_oficial_ld2"
>

export class LD2 extends Model<LD2Attributes, LD2CreationAttributes> implements LD2Attributes {
	declare codigo_ld2: number
	declare codigo_ld1: number | null
	declare nombre_ld2: string | null
	declare cod_oficial_ld2: string | null

	static initModel(sequelize: Sequelize.Sequelize): typeof LD2 {
		return LD2.init(
			{
				codigo_ld2: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
				codigo_ld1: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "ld1", key: "codigo_ld1" },
				},
				nombre_ld2: { type: DataTypes.STRING(255), allowNull: true },
				cod_oficial_ld2: { type: DataTypes.STRING(5), allowNull: true },
			},
			{ sequelize, tableName: "ld2", schema: "dbo", timestamps: false },
		)
	}

	static associate(db: any): void {
		LD2.belongsTo(db.LD1, { foreignKey: "codigo_ld1", as: "pais" })
		LD2.hasMany(db.LD3, { foreignKey: "codigo_ld2", as: "municipios" })
	}
}

export default LD2
