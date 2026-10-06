import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

/**
 * Usuario administrativo de la plataforma.
 *
 * Importante: los **donadores no son usuarios**. No tienen contraseña ni
 * sesión; se identifican por OTP contra su correo. Esta tabla es solo para el
 * personal que opera el registro.
 */
export interface RV_USUARIOAttributes {
	id: number
	usuario: string
	email: string
	nombre: string
	/** bcrypt, cost >= 12 */
	password_hash: string
	activo: boolean
	debe_cambiar_password: boolean
	intentos_fallidos: number
	bloqueado_hasta?: Date | null
	ultimo_acceso?: Date | null
	mfa_habilitado: boolean
	/** TOTP, cifrado en la capa de aplicación */
	mfa_secret?: string | null
	/** Hashes de códigos de un solo uso */
	mfa_codigos_respaldo?: object | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_USUARIOPk = "id"
export type RV_USUARIOId = RV_USUARIO[RV_USUARIOPk]
export type RV_USUARIOOptionalAttributes =
	| "id"
	| "activo"
	| "debe_cambiar_password"
	| "intentos_fallidos"
	| "bloqueado_hasta"
	| "ultimo_acceso"
	| "mfa_habilitado"
	| "mfa_secret"
	| "mfa_codigos_respaldo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_USUARIOCreationAttributes = Optional<
	RV_USUARIOAttributes,
	RV_USUARIOOptionalAttributes
>

export class RV_USUARIO
	extends Model<RV_USUARIOAttributes, RV_USUARIOCreationAttributes>
	implements RV_USUARIOAttributes
{
	declare id: number
	declare usuario: string
	declare email: string
	declare nombre: string
	declare password_hash: string
	declare activo: boolean
	declare debe_cambiar_password: boolean
	declare intentos_fallidos: number
	declare bloqueado_hasta: Date | null
	declare ultimo_acceso: Date | null
	declare mfa_habilitado: boolean
	declare mfa_secret: string | null
	declare mfa_codigos_respaldo: object | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_USUARIO {
		return RV_USUARIO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				usuario: { type: DataTypes.STRING(50), allowNull: false },
				email: { type: DataTypes.STRING(150), allowNull: false },
				nombre: { type: DataTypes.STRING(150), allowNull: false },
				password_hash: { type: DataTypes.STRING(255), allowNull: false },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				debe_cambiar_password: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: true,
				},
				intentos_fallidos: {
					type: DataTypes.SMALLINT,
					allowNull: false,
					defaultValue: 0,
				},
				bloqueado_hasta: { type: DataTypes.DATE, allowNull: true },
				ultimo_acceso: { type: DataTypes.DATE, allowNull: true },
				mfa_habilitado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				mfa_secret: { type: DataTypes.STRING(255), allowNull: true },
				mfa_codigos_respaldo: columnaJson("mfa_codigos_respaldo", { allowNull: true }),
			},
			{
				sequelize,
				tableName: "rv_usuario",
				timestamps: true,
				paranoid: true,
				// El hash de contraseña y el secreto MFA nunca deben viajar por
				// accidente en un `findAll()`. El login usa
				// `RV_USUARIO.scope("conCredenciales")`: invocar un scope descarta
				// el defaultScope, así que ahí sí llegan los campos completos.
				defaultScope: {
					attributes: { exclude: ["password_hash", "mfa_secret", "mfa_codigos_respaldo"] },
				},
				scopes: {
					conCredenciales: {},
				},
			},
		)
	}

	static associate(db: any): void {
		RV_USUARIO.belongsToMany(db.RV_ROL, {
			through: db.RV_USUARIO_ROL,
			foreignKey: "usuario_id",
			otherKey: "rol_id",
			as: "roles",
		})
		RV_USUARIO.hasMany(db.RV_USUARIO_ROL, { foreignKey: "usuario_id", as: "asignaciones" })
		RV_USUARIO.hasMany(db.RV_USUARIO_SESION, { foreignKey: "usuario_id", as: "sesiones" })
	}
}

export default RV_USUARIO
