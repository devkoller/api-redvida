import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Aviso de privacidad versionado.
 *
 * Mismo principio que el consentimiento: hay que poder probar qué aviso estaba
 * vigente cuando cada persona entregó sus datos. `rv_donador.aviso_privacidad_id`
 * apunta aquí.
 *
 * Un índice único parcial más el trigger `tg_rv_aviso_vigencia` garantizan que
 * solo exista **un** aviso vigente a la vez: publicar uno nuevo cierra el
 * anterior automáticamente.
 */
export interface RV_AVISO_PRIVACIDADAttributes {
	id: number
	/** 'v1', 'v2'... */
	version: string
	contenido: string
	/** SHA-256 del texto exacto */
	hash_contenido: string
	vigente_desde: Date
	vigente_hasta?: Date | null
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_AVISO_PRIVACIDADPk = "id"
export type RV_AVISO_PRIVACIDADId = RV_AVISO_PRIVACIDAD[RV_AVISO_PRIVACIDADPk]
export type RV_AVISO_PRIVACIDADOptionalAttributes =
	| "id"
	| "vigente_hasta"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_AVISO_PRIVACIDADCreationAttributes = Optional<
	RV_AVISO_PRIVACIDADAttributes,
	RV_AVISO_PRIVACIDADOptionalAttributes
>

export class RV_AVISO_PRIVACIDAD
	extends Model<RV_AVISO_PRIVACIDADAttributes, RV_AVISO_PRIVACIDADCreationAttributes>
	implements RV_AVISO_PRIVACIDADAttributes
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

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_AVISO_PRIVACIDAD {
		return RV_AVISO_PRIVACIDAD.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				version: { type: DataTypes.STRING(20), allowNull: false },
				contenido: { type: DataTypes.TEXT, allowNull: false },
				hash_contenido: { type: DataTypes.STRING(64), allowNull: false },
				vigente_desde: { type: DataTypes.DATE, allowNull: false },
				vigente_hasta: { type: DataTypes.DATE, allowNull: true },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_aviso_privacidad",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_AVISO_PRIVACIDAD.hasMany(db.RV_DONADOR, {
			foreignKey: "aviso_privacidad_id",
			as: "donadores",
		})
	}
}

export default RV_AVISO_PRIVACIDAD
