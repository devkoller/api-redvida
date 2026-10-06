import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_ESTADO_CIVILAttributes {
	id: number
	clave: string
	nombre: string
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_ESTADO_CIVILPk = "id"
export type RV_CAT_ESTADO_CIVILId = RV_CAT_ESTADO_CIVIL[RV_CAT_ESTADO_CIVILPk]
export type RV_CAT_ESTADO_CIVILOptionalAttributes =
	| "id"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_ESTADO_CIVILCreationAttributes = Optional<
	RV_CAT_ESTADO_CIVILAttributes,
	RV_CAT_ESTADO_CIVILOptionalAttributes
>

export class RV_CAT_ESTADO_CIVIL
	extends Model<RV_CAT_ESTADO_CIVILAttributes, RV_CAT_ESTADO_CIVILCreationAttributes>
	implements RV_CAT_ESTADO_CIVILAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_ESTADO_CIVIL {
		return RV_CAT_ESTADO_CIVIL.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(30), allowNull: false },
				nombre: { type: DataTypes.STRING(100), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_estado_civil",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CAT_ESTADO_CIVIL
