import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_MUNICIPIOAttributes {
	id: number
	estado_id: number
	/** Clave INEGI */
	clave: string
	nombre: string
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_MUNICIPIOPk = "id"
export type RV_CAT_MUNICIPIOId = RV_CAT_MUNICIPIO[RV_CAT_MUNICIPIOPk]
export type RV_CAT_MUNICIPIOOptionalAttributes =
	| "id"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_MUNICIPIOCreationAttributes = Optional<
	RV_CAT_MUNICIPIOAttributes,
	RV_CAT_MUNICIPIOOptionalAttributes
>

export class RV_CAT_MUNICIPIO
	extends Model<RV_CAT_MUNICIPIOAttributes, RV_CAT_MUNICIPIOCreationAttributes>
	implements RV_CAT_MUNICIPIOAttributes
{
	declare id: number
	declare estado_id: number
	declare clave: string
	declare nombre: string
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_MUNICIPIO {
		return RV_CAT_MUNICIPIO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				estado_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_cat_estado", key: "id" },
				},
				clave: { type: DataTypes.STRING(10), allowNull: false },
				nombre: { type: DataTypes.STRING(150), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_municipio",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CAT_MUNICIPIO.belongsTo(db.RV_CAT_ESTADO, { foreignKey: "estado_id", as: "estado" })
	}
}

export default RV_CAT_MUNICIPIO
