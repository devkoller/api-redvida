import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { TIPO_IP } from "@/config/db/columnas"

/**
 * Sesiones con refresh token rotativo (RV-8.1).
 *
 * `reemplazada_por` apunta a la sesión que sustituyó a ésta en la rotación:
 * si llega un refresh token ya reemplazado, es señal de robo del token y se
 * debe revocar toda la cadena.
 */
export interface RV_USUARIO_SESIONAttributes {
	id: string
	usuario_id: number
	/** SHA-256; el token en claro nunca se guarda */
	refresh_token_hash: string
	expira_en: Date
	revocada: boolean
	revocada_en?: Date | null
	reemplazada_por?: string | null
	ip?: string | null
	user_agent?: string | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_USUARIO_SESIONPk = "id"
export type RV_USUARIO_SESIONId = RV_USUARIO_SESION[RV_USUARIO_SESIONPk]
export type RV_USUARIO_SESIONOptionalAttributes =
	| "id"
	| "revocada"
	| "revocada_en"
	| "reemplazada_por"
	| "ip"
	| "user_agent"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_USUARIO_SESIONCreationAttributes = Optional<
	RV_USUARIO_SESIONAttributes,
	RV_USUARIO_SESIONOptionalAttributes
>

export class RV_USUARIO_SESION
	extends Model<RV_USUARIO_SESIONAttributes, RV_USUARIO_SESIONCreationAttributes>
	implements RV_USUARIO_SESIONAttributes
{
	declare id: string
	declare usuario_id: number
	declare refresh_token_hash: string
	declare expira_en: Date
	declare revocada: boolean
	declare revocada_en: Date | null
	declare reemplazada_por: string | null
	declare ip: string | null
	declare user_agent: string | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_USUARIO_SESION {
		return RV_USUARIO_SESION.init(
			{
				id: {
					autoIncrement: true,
					// BIGINT IDENTITY: el driver devuelve bigint como string para no
					// perder precisión. El tipo lo refleja a propósito.
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				usuario_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_usuario", key: "id" },
				},
				refresh_token_hash: { type: DataTypes.STRING(64), allowNull: false },
				expira_en: { type: DataTypes.DATE, allowNull: false },
				revocada: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				revocada_en: { type: DataTypes.DATE, allowNull: true },
				// Puntero histórico, sin FK en la base (SQL Server no admite una FK
				// autorreferenciada con acción referencial).
				reemplazada_por: { type: DataTypes.BIGINT, allowNull: true },
				ip: { type: TIPO_IP, allowNull: true },
				user_agent: { type: DataTypes.STRING(500), allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_usuario_sesion",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_USUARIO_SESION.belongsTo(db.RV_USUARIO, { foreignKey: "usuario_id", as: "usuario" })
	}
}

export default RV_USUARIO_SESION
