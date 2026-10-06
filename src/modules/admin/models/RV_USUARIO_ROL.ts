import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_USUARIO_ROLAttributes {
	id: number
	usuario_id: number
	rol_id: number
	asignado_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_USUARIO_ROLPk = "id"
export type RV_USUARIO_ROLId = RV_USUARIO_ROL[RV_USUARIO_ROLPk]
export type RV_USUARIO_ROLOptionalAttributes =
	| "id"
	| "asignado_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_USUARIO_ROLCreationAttributes = Optional<
	RV_USUARIO_ROLAttributes,
	RV_USUARIO_ROLOptionalAttributes
>

export class RV_USUARIO_ROL
	extends Model<RV_USUARIO_ROLAttributes, RV_USUARIO_ROLCreationAttributes>
	implements RV_USUARIO_ROLAttributes
{
	declare id: number
	declare usuario_id: number
	declare rol_id: number
	declare asignado_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_USUARIO_ROL {
		return RV_USUARIO_ROL.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				usuario_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_usuario", key: "id" },
				},
				rol_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_rol", key: "id" },
				},
				asignado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_usuario_rol",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_USUARIO_ROL
