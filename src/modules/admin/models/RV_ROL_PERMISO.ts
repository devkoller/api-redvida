import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_ROL_PERMISOAttributes {
	id: number
	rol_id: number
	permiso_id: number
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_ROL_PERMISOPk = "id"
export type RV_ROL_PERMISOId = RV_ROL_PERMISO[RV_ROL_PERMISOPk]
export type RV_ROL_PERMISOOptionalAttributes =
	| "id"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_ROL_PERMISOCreationAttributes = Optional<
	RV_ROL_PERMISOAttributes,
	RV_ROL_PERMISOOptionalAttributes
>

export class RV_ROL_PERMISO
	extends Model<RV_ROL_PERMISOAttributes, RV_ROL_PERMISOCreationAttributes>
	implements RV_ROL_PERMISOAttributes
{
	declare id: number
	declare rol_id: number
	declare permiso_id: number
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_ROL_PERMISO {
		return RV_ROL_PERMISO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				rol_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_rol", key: "id" },
				},
				permiso_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_permiso", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_rol_permiso",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_ROL_PERMISO
