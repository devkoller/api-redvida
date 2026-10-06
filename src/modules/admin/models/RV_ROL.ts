import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export interface RV_ROLAttributes {
	id: number
	/** admin, operador, validador_clinico, consulta... */
	clave: string
	nombre: string
	descripcion?: string | null
	/** Protege los roles base de ser borrados desde el panel */
	es_sistema: boolean
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_ROLPk = "id"
export type RV_ROLId = RV_ROL[RV_ROLPk]
export type RV_ROLOptionalAttributes =
	| "id"
	| "descripcion"
	| "es_sistema"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_ROLCreationAttributes = Optional<RV_ROLAttributes, RV_ROLOptionalAttributes>

export class RV_ROL
	extends Model<RV_ROLAttributes, RV_ROLCreationAttributes>
	implements RV_ROLAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare descripcion: string | null
	declare es_sistema: boolean
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_ROL {
		return RV_ROL.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(50), allowNull: false },
				nombre: { type: DataTypes.STRING(100), allowNull: false },
				descripcion: { type: DataTypes.STRING(255), allowNull: true },
				es_sistema: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_rol",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_ROL.belongsToMany(db.RV_USUARIO, {
			through: db.RV_USUARIO_ROL,
			foreignKey: "rol_id",
			otherKey: "usuario_id",
			as: "usuarios",
		})
		RV_ROL.belongsToMany(db.RV_PERMISO, {
			through: db.RV_ROL_PERMISO,
			foreignKey: "rol_id",
			otherKey: "permiso_id",
			as: "permisos",
		})
	}
}

export default RV_ROL
