import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { TIPO_IP } from "@/config/db/columnas"

/**
 * Resolución de un `codigo_registro` a una identidad real. **Inmutable.**
 *
 * Es la operación de mayor sensibilidad del sistema: el único punto donde la
 * seudonimización se levanta. Exige permiso `donador:reveal` y justificación
 * de al menos 20 caracteres (CHECK en la base, para que no se despache con
 * un "." o un "ok").
 *
 * Se modela como tabla propia y no como una fila más de auditoría porque debe
 * ser consultable directamente ante un requerimiento de la autoridad.
 *
 * `paranoid: false` y `updatedAt: false`: el trigger de inmutabilidad bloquea
 * todo UPDATE, incluido el borrado lógico de Sequelize.
 */
export interface RV_REVELACIONAttributes {
	id: string
	usuario_id: number
	donador_id: number
	codigo_registro: string
	busqueda_id?: string | null
	justificacion: string
	referencia_caso?: string | null
	ip?: string | null
	user_agent?: string | null
	createdAt?: Date
}

export type RV_REVELACIONPk = "id"
export type RV_REVELACIONId = RV_REVELACION[RV_REVELACIONPk]
export type RV_REVELACIONOptionalAttributes =
	| "id"
	| "busqueda_id"
	| "referencia_caso"
	| "ip"
	| "user_agent"
	| "createdAt"
export type RV_REVELACIONCreationAttributes = Optional<
	RV_REVELACIONAttributes,
	RV_REVELACIONOptionalAttributes
>

export class RV_REVELACION
	extends Model<RV_REVELACIONAttributes, RV_REVELACIONCreationAttributes>
	implements RV_REVELACIONAttributes
{
	declare id: string
	declare usuario_id: number
	declare donador_id: number
	declare codigo_registro: string
	declare busqueda_id: string | null
	declare justificacion: string
	declare referencia_caso: string | null
	declare ip: string | null
	declare user_agent: string | null
	declare createdAt: Date

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_REVELACION {
		return RV_REVELACION.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				usuario_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_usuario", key: "id" },
				},
				donador_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_donador", key: "id" },
				},
				codigo_registro: { type: DataTypes.STRING(20), allowNull: false },
				busqueda_id: {
					type: DataTypes.BIGINT,
					allowNull: true,
					references: { model: "rv_busqueda", key: "id" },
				},
				justificacion: { type: DataTypes.TEXT, allowNull: false },
				referencia_caso: { type: DataTypes.STRING(50), allowNull: true },
				ip: { type: TIPO_IP, allowNull: true },
				user_agent: { type: DataTypes.STRING(500), allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_revelacion",
				timestamps: true,
				updatedAt: false,
				paranoid: false,
			},
		)
	}

	static associate(db: any): void {
		RV_REVELACION.belongsTo(db.RV_USUARIO, { foreignKey: "usuario_id", as: "usuario" })
		RV_REVELACION.belongsTo(db.RV_DONADOR, { foreignKey: "donador_id", as: "donador" })
		RV_REVELACION.belongsTo(db.RV_BUSQUEDA, { foreignKey: "busqueda_id", as: "busqueda" })
	}
}

export default RV_REVELACION
