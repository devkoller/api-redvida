import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_PAISAttributes {
	id: number
	/** ISO 3166-1 alfa-3 */
	clave: string
	nombre: string
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_PAISPk = "id"
export type RV_CAT_PAISId = RV_CAT_PAIS[RV_CAT_PAISPk]
export type RV_CAT_PAISOptionalAttributes =
	| "id"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_PAISCreationAttributes = Optional<
	RV_CAT_PAISAttributes,
	RV_CAT_PAISOptionalAttributes
>

export class RV_CAT_PAIS
	extends Model<RV_CAT_PAISAttributes, RV_CAT_PAISCreationAttributes>
	implements RV_CAT_PAISAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_PAIS {
		return RV_CAT_PAIS.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(3), allowNull: false },
				nombre: { type: DataTypes.STRING(100), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_pais",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CAT_PAIS.hasMany(db.RV_CAT_ESTADO, { foreignKey: "pais_id", as: "estados" })
	}
}

export default RV_CAT_PAIS
