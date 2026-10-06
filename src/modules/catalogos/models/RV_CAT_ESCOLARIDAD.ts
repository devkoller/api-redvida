import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_ESCOLARIDADAttributes {
	id: number
	clave: string
	nombre: string
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_ESCOLARIDADPk = "id"
export type RV_CAT_ESCOLARIDADId = RV_CAT_ESCOLARIDAD[RV_CAT_ESCOLARIDADPk]
export type RV_CAT_ESCOLARIDADOptionalAttributes =
	| "id"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_ESCOLARIDADCreationAttributes = Optional<
	RV_CAT_ESCOLARIDADAttributes,
	RV_CAT_ESCOLARIDADOptionalAttributes
>

export class RV_CAT_ESCOLARIDAD
	extends Model<RV_CAT_ESCOLARIDADAttributes, RV_CAT_ESCOLARIDADCreationAttributes>
	implements RV_CAT_ESCOLARIDADAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_ESCOLARIDAD {
		return RV_CAT_ESCOLARIDAD.init(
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
				tableName: "rv_cat_escolaridad",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CAT_ESCOLARIDAD
