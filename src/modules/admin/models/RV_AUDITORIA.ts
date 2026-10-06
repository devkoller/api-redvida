import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson, TIPO_IP } from "@/config/db/columnas"

/**
 * Bitácora inmutable.
 *
 * `tg_rv_auditoria_inmutable` bloquea UPDATE y DELETE a nivel de motor. Como
 * el borrado lógico de Sequelize se implementa **como un UPDATE**, `paranoid`
 * debe ir en `false`: activarlo haría que cualquier `destroy()` reventara con
 * un error de la base en vez de fallar de forma legible.
 *
 * `updatedAt: false` por lo mismo: la fila nunca cambia después del INSERT.
 */
export interface RV_AUDITORIAAttributes {
	id: string
	usuario_id?: number | null
	/** Desnormalizado: sobrevive al borrado lógico del usuario */
	usuario_nombre?: string | null
	accion: string
	entidad: string
	entidad_id?: string | null
	datos_antes?: object | null
	datos_despues?: object | null
	ip?: string | null
	user_agent?: string | null
	ruta?: string | null
	metodo_http?: string | null
	createdAt?: Date
}

export type RV_AUDITORIAPk = "id"
export type RV_AUDITORIAId = RV_AUDITORIA[RV_AUDITORIAPk]
export type RV_AUDITORIAOptionalAttributes =
	| "id"
	| "usuario_id"
	| "usuario_nombre"
	| "entidad_id"
	| "datos_antes"
	| "datos_despues"
	| "ip"
	| "user_agent"
	| "ruta"
	| "metodo_http"
	| "createdAt"
export type RV_AUDITORIACreationAttributes = Optional<
	RV_AUDITORIAAttributes,
	RV_AUDITORIAOptionalAttributes
>

export class RV_AUDITORIA
	extends Model<RV_AUDITORIAAttributes, RV_AUDITORIACreationAttributes>
	implements RV_AUDITORIAAttributes
{
	declare id: string
	declare usuario_id: number | null
	declare usuario_nombre: string | null
	declare accion: string
	declare entidad: string
	declare entidad_id: string | null
	declare datos_antes: object | null
	declare datos_despues: object | null
	declare ip: string | null
	declare user_agent: string | null
	declare ruta: string | null
	declare metodo_http: string | null
	declare createdAt: Date

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_AUDITORIA {
		return RV_AUDITORIA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				usuario_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
				usuario_nombre: { type: DataTypes.STRING(150), allowNull: true },
				accion: { type: DataTypes.STRING(50), allowNull: false },
				entidad: { type: DataTypes.STRING(100), allowNull: false },
				entidad_id: { type: DataTypes.STRING(50), allowNull: true },
				datos_antes: columnaJson("datos_antes", { allowNull: true }),
				datos_despues: columnaJson("datos_despues", { allowNull: true }),
				ip: { type: TIPO_IP, allowNull: true },
				user_agent: { type: DataTypes.STRING(500), allowNull: true },
				ruta: { type: DataTypes.STRING(255), allowNull: true },
				metodo_http: { type: DataTypes.STRING(10), allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_auditoria",
				timestamps: true,
				updatedAt: false,
				paranoid: false,
			},
		)
	}

	static associate(db: any): void {
		RV_AUDITORIA.belongsTo(db.RV_USUARIO, { foreignKey: "usuario_id", as: "usuario" })
	}
}

export default RV_AUDITORIA
