import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_OCUPACIONAttributes {
	id: number
	clave: string
	nombre: string
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_OCUPACIONPk = "id"
export type RV_CAT_OCUPACIONId = RV_CAT_OCUPACION[RV_CAT_OCUPACIONPk]
export type RV_CAT_OCUPACIONOptionalAttributes =
	| "id"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_OCUPACIONCreationAttributes = Optional<
	RV_CAT_OCUPACIONAttributes,
	RV_CAT_OCUPACIONOptionalAttributes
>

export class RV_CAT_OCUPACION
	extends Model<RV_CAT_OCUPACIONAttributes, RV_CAT_OCUPACIONCreationAttributes>
	implements RV_CAT_OCUPACIONAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_OCUPACION {
		return RV_CAT_OCUPACION.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(30), allowNull: false },
				nombre: { type: DataTypes.STRING(150), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_ocupacion",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CAT_OCUPACION
