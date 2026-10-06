import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * `hcg_produccion.dbo.ld1` — países. Generado con sequelize-auto y adaptado al
 * estilo del repo. Solo lectura.
 */
export interface LD1Attributes {
	codigo_ld1: number
	nombre_ld1?: string | null
	/** Clave oficial (INEGI/ISO numérico) */
	cod_oficial_ld1?: string | null
}

export type LD1CreationAttributes = Optional<LD1Attributes, "nombre_ld1" | "cod_oficial_ld1">

export class LD1 extends Model<LD1Attributes, LD1CreationAttributes> implements LD1Attributes {
	declare codigo_ld1: number
	declare nombre_ld1: string | null
	declare cod_oficial_ld1: string | null

	static initModel(sequelize: Sequelize.Sequelize): typeof LD1 {
		return LD1.init(
			{
				codigo_ld1: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
				nombre_ld1: { type: DataTypes.STRING(255), allowNull: true },
				cod_oficial_ld1: { type: DataTypes.STRING(5), allowNull: true },
			},
			{ sequelize, tableName: "ld1", schema: "dbo", timestamps: false },
		)
	}

	static associate(db: any): void {
		LD1.hasMany(db.LD2, { foreignKey: "codigo_ld1", as: "estados" })
	}
}

export default LD1
