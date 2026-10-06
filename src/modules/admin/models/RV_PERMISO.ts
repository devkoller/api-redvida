import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Permiso atómico. `clave` = `modulo:accion` (`donador:reveal`).
 *
 * El permiso más sensible del sistema es `donador:reveal`: es el único que
 * permite traducir un `codigo_registro` a una persona real, y su ejercicio
 * queda registrado en `rv_revelacion` con justificación obligatoria.
 */
export interface RV_PERMISOAttributes {
	id: number
	clave: string
	modulo: string
	accion: string
	descripcion?: string | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_PERMISOPk = "id"
export type RV_PERMISOId = RV_PERMISO[RV_PERMISOPk]
export type RV_PERMISOOptionalAttributes =
	| "id"
	| "descripcion"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_PERMISOCreationAttributes = Optional<
	RV_PERMISOAttributes,
	RV_PERMISOOptionalAttributes
>

export class RV_PERMISO
	extends Model<RV_PERMISOAttributes, RV_PERMISOCreationAttributes>
	implements RV_PERMISOAttributes
{
	declare id: number
	declare clave: string
	declare modulo: string
	declare accion: string
	declare descripcion: string | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_PERMISO {
		return RV_PERMISO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(50), allowNull: false },
				modulo: { type: DataTypes.STRING(30), allowNull: false },
				accion: { type: DataTypes.STRING(30), allowNull: false },
				descripcion: { type: DataTypes.STRING(255), allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_permiso",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_PERMISO.belongsToMany(db.RV_ROL, {
			through: db.RV_ROL_PERMISO,
			foreignKey: "permiso_id",
			otherKey: "rol_id",
			as: "roles",
		})
	}
}

export default RV_PERMISO
