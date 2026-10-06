import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { TIPO_IP } from "@/config/db/columnas"

/**
 * OTP de verificación de correo del donador.
 *
 * El código **nunca** se guarda en claro: solo su SHA-256. Un índice único
 * parcial en el DDL garantiza un solo OTP vivo por donador, así que emitir uno
 * nuevo obliga a invalidar el anterior.
 *
 * Vigencia 10 minutos, máximo 5 intentos (el CHECK de la base tolera hasta 10
 * por si la regla se relaja; el corte real lo aplica el servicio).
 */
export interface RV_DONADOR_OTPAttributes {
	id: string
	donador_id: number
	/** SHA-256 del OTP */
	otp_hash: string
	expira_en: Date
	intentos: number
	usado: boolean
	usado_en?: Date | null
	ip_solicitud?: string | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_DONADOR_OTPPk = "id"
export type RV_DONADOR_OTPId = RV_DONADOR_OTP[RV_DONADOR_OTPPk]
export type RV_DONADOR_OTPOptionalAttributes =
	| "id"
	| "intentos"
	| "usado"
	| "usado_en"
	| "ip_solicitud"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_DONADOR_OTPCreationAttributes = Optional<
	RV_DONADOR_OTPAttributes,
	RV_DONADOR_OTPOptionalAttributes
>

export class RV_DONADOR_OTP
	extends Model<RV_DONADOR_OTPAttributes, RV_DONADOR_OTPCreationAttributes>
	implements RV_DONADOR_OTPAttributes
{
	declare id: string
	declare donador_id: number
	declare otp_hash: string
	declare expira_en: Date
	declare intentos: number
	declare usado: boolean
	declare usado_en: Date | null
	declare ip_solicitud: string | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_DONADOR_OTP {
		return RV_DONADOR_OTP.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				donador_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_donador", key: "id" },
				},
				otp_hash: { type: DataTypes.STRING(64), allowNull: false },
				expira_en: { type: DataTypes.DATE, allowNull: false },
				intentos: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
				usado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				usado_en: { type: DataTypes.DATE, allowNull: true },
				ip_solicitud: { type: TIPO_IP, allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_donador_otp",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_DONADOR_OTP.belongsTo(db.RV_DONADOR, { foreignKey: "donador_id", as: "donador" })
	}
}

export default RV_DONADOR_OTP
