import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type UbicacionMenu = "header" | "footer" | "legal"

export interface RV_CMS_MENUAttributes {
	id: number
	ubicacion: UbicacionMenu
	etiqueta: string
	url: string
	orden: number
	padre_id?: number | null
	visible: boolean
	abrir_nueva_pestana: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CMS_MENUPk = "id"
export type RV_CMS_MENUId = RV_CMS_MENU[RV_CMS_MENUPk]
export type RV_CMS_MENUOptionalAttributes =
	| "id"
	| "orden"
	| "padre_id"
	| "visible"
	| "abrir_nueva_pestana"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CMS_MENUCreationAttributes = Optional<
	RV_CMS_MENUAttributes,
	RV_CMS_MENUOptionalAttributes
>

export class RV_CMS_MENU
	extends Model<RV_CMS_MENUAttributes, RV_CMS_MENUCreationAttributes>
	implements RV_CMS_MENUAttributes
{
	declare id: number
	declare ubicacion: UbicacionMenu
	declare etiqueta: string
	declare url: string
	declare orden: number
	declare padre_id: number | null
	declare visible: boolean
	declare abrir_nueva_pestana: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CMS_MENU {
		return RV_CMS_MENU.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				ubicacion: { type: DataTypes.STRING(20), allowNull: false },
				etiqueta: { type: DataTypes.STRING(100), allowNull: false },
				url: { type: DataTypes.STRING(255), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				padre_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cms_menu", key: "id" },
				},
				visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				abrir_nueva_pestana: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
			},
			{
				sequelize,
				tableName: "rv_cms_menu",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CMS_MENU.belongsTo(db.RV_CMS_MENU, { foreignKey: "padre_id", as: "padre" })
		RV_CMS_MENU.hasMany(db.RV_CMS_MENU, { foreignKey: "padre_id", as: "hijos" })
	}
}

export default RV_CMS_MENU
