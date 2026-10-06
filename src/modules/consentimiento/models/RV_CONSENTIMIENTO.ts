import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { TIPO_IP } from "@/config/db/columnas"

/**
 * Evidencia legal del consentimiento informado. **Inmutable.**
 *
 * `tg_rv_consentimiento_inmutable` bloquea UPDATE y DELETE en el motor. Como
 * el borrado lógico de Sequelize es un UPDATE, `paranoid` va en `false`: una
 * evidencia de consentimiento no debe poder desaparecer ni siquiera de forma
 * lógica. Las columnas `updatedAt`/`deletedAt` existen por uniformidad de
 * esquema pero su valor nunca cambia.
 *
 * `hash_documento` es lo que permite demostrar meses después qué texto exacto
 * aceptó esa persona, aunque el documento haya cambiado de versión desde
 * entonces.
 */
export interface RV_CONSENTIMIENTOAttributes {
	id: string
	donador_id: number
	version_documento: string
	/** SHA-256 del texto exacto aceptado */
	hash_documento: string
	firma_path?: string | null
	ip_origen?: string | null
	user_agent?: string | null
	pdf_path?: string | null
	pdf_hash?: string | null
	fecha_aceptacion: Date
	createdAt?: Date
}

export type RV_CONSENTIMIENTOPk = "id"
export type RV_CONSENTIMIENTOId = RV_CONSENTIMIENTO[RV_CONSENTIMIENTOPk]
export type RV_CONSENTIMIENTOOptionalAttributes =
	| "id"
	| "firma_path"
	| "ip_origen"
	| "user_agent"
	| "pdf_path"
	| "pdf_hash"
	| "fecha_aceptacion"
	| "createdAt"
export type RV_CONSENTIMIENTOCreationAttributes = Optional<
	RV_CONSENTIMIENTOAttributes,
	RV_CONSENTIMIENTOOptionalAttributes
>

export class RV_CONSENTIMIENTO
	extends Model<RV_CONSENTIMIENTOAttributes, RV_CONSENTIMIENTOCreationAttributes>
	implements RV_CONSENTIMIENTOAttributes
{
	declare id: string
	declare donador_id: number
	declare version_documento: string
	declare hash_documento: string
	declare firma_path: string | null
	declare ip_origen: string | null
	declare user_agent: string | null
	declare pdf_path: string | null
	declare pdf_hash: string | null
	declare fecha_aceptacion: Date
	declare createdAt: Date

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CONSENTIMIENTO {
		return RV_CONSENTIMIENTO.init(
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
				version_documento: { type: DataTypes.STRING(20), allowNull: false },
				hash_documento: { type: DataTypes.STRING(64), allowNull: false },
				firma_path: { type: DataTypes.STRING(500), allowNull: true },
				ip_origen: { type: TIPO_IP, allowNull: true },
				user_agent: { type: DataTypes.STRING(500), allowNull: true },
				pdf_path: { type: DataTypes.STRING(500), allowNull: true },
				pdf_hash: { type: DataTypes.STRING(64), allowNull: true },
				fecha_aceptacion: {
					type: DataTypes.DATE,
					allowNull: false,
					defaultValue: DataTypes.NOW,
				},
			},
			{
				sequelize,
				tableName: "rv_consentimiento",
				timestamps: true,
				updatedAt: false,
				paranoid: false,
			},
		)
	}

	static associate(db: any): void {
		RV_CONSENTIMIENTO.belongsTo(db.RV_DONADOR, { foreignKey: "donador_id", as: "donador" })
	}
}

export default RV_CONSENTIMIENTO
