import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Texto del consentimiento informado, versionado.
 *
 * Mismo principio que `rv_aviso_privacidad`: una fila por versión, **inmutable**
 * —editar el documento es crear `vN+1`—, con el SHA-256 del texto exacto, que es
 * la evidencia de qué firmó cada persona (`rv_consentimiento.hash_documento`).
 * El trigger `tg_rv_consent_doc_vigencia` cierra la vigencia de la anterior al
 * insertar la nueva, así que solo hay una vigente.
 */
export interface RV_CONSENTIMIENTO_DOCUMENTOAttributes {
	id: number
	version: string
	contenido: string
	hash_contenido: string
	vigente_desde: Date
	vigente_hasta?: Date | null
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CONSENTIMIENTO_DOCUMENTOCreationAttributes = Optional<
	RV_CONSENTIMIENTO_DOCUMENTOAttributes,
	"id" | "vigente_hasta" | "activo" | "createdAt" | "updatedAt" | "deletedAt"
>

export class RV_CONSENTIMIENTO_DOCUMENTO
	extends Model<
		RV_CONSENTIMIENTO_DOCUMENTOAttributes,
		RV_CONSENTIMIENTO_DOCUMENTOCreationAttributes
	>
	implements RV_CONSENTIMIENTO_DOCUMENTOAttributes
{
	declare id: number
	declare version: string
	declare contenido: string
	declare hash_contenido: string
	declare vigente_desde: Date
	declare vigente_hasta: Date | null
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CONSENTIMIENTO_DOCUMENTO {
		return RV_CONSENTIMIENTO_DOCUMENTO.init(
			{
				id: { autoIncrement: true, type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
				version: { type: DataTypes.STRING(20), allowNull: false },
				contenido: { type: DataTypes.TEXT, allowNull: false },
				hash_contenido: { type: DataTypes.STRING(64), allowNull: false },
				vigente_desde: { type: DataTypes.DATE, allowNull: false },
				vigente_hasta: { type: DataTypes.DATE, allowNull: true },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{ sequelize, tableName: "rv_consentimiento_documento", timestamps: true, paranoid: true },
		)
	}
}

export default RV_CONSENTIMIENTO_DOCUMENTO
