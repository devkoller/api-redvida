import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_SEXOAttributes {
	id: number
	clave: string
	nombre: string
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_SEXOPk = "id"
export type RV_CAT_SEXOId = RV_CAT_SEXO[RV_CAT_SEXOPk]
export type RV_CAT_SEXOOptionalAttributes =
	| "id"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_SEXOCreationAttributes = Optional<
	RV_CAT_SEXOAttributes,
	RV_CAT_SEXOOptionalAttributes
>

export class RV_CAT_SEXO
	extends Model<RV_CAT_SEXOAttributes, RV_CAT_SEXOCreationAttributes>
	implements RV_CAT_SEXOAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_SEXO {
		return RV_CAT_SEXO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				// Sin `unique: true`: la unicidad vive en un índice PARCIAL del DDL
				// (WHERE "deletedAt" IS NULL). Declararla aquí crearía una
				// restricción única total que rompería el re-alta tras baja lógica.
				clave: { type: DataTypes.STRING(30), allowNull: false },
				nombre: { type: DataTypes.STRING(100), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_sexo",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CAT_SEXO
