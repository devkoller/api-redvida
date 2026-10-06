import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_CAT_ESTADOAttributes {
	id: number
	pais_id: number
	/** Clave INEGI para México */
	clave: string
	nombre: string
	abreviatura?: string | null
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_ESTADOPk = "id"
export type RV_CAT_ESTADOId = RV_CAT_ESTADO[RV_CAT_ESTADOPk]
export type RV_CAT_ESTADOOptionalAttributes =
	| "id"
	| "abreviatura"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_ESTADOCreationAttributes = Optional<
	RV_CAT_ESTADOAttributes,
	RV_CAT_ESTADOOptionalAttributes
>

export class RV_CAT_ESTADO
	extends Model<RV_CAT_ESTADOAttributes, RV_CAT_ESTADOCreationAttributes>
	implements RV_CAT_ESTADOAttributes
{
	declare id: number
	declare pais_id: number
	declare clave: string
	declare nombre: string
	declare abreviatura: string | null
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_ESTADO {
		return RV_CAT_ESTADO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				pais_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_cat_pais", key: "id" },
				},
				clave: { type: DataTypes.STRING(10), allowNull: false },
				nombre: { type: DataTypes.STRING(100), allowNull: false },
				abreviatura: { type: DataTypes.STRING(10), allowNull: true },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_estado",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CAT_ESTADO.belongsTo(db.RV_CAT_PAIS, { foreignKey: "pais_id", as: "pais" })
		RV_CAT_ESTADO.hasMany(db.RV_CAT_MUNICIPIO, { foreignKey: "estado_id", as: "municipios" })
	}
}

export default RV_CAT_ESTADO
