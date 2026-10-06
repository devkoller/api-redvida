import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Alelos válidos según IMGT/HLA.
 *
 * La usa `validateAgainstReference()` del parser de ingesta (RV-5.1) para
 * rechazar alelos inexistentes, y el autocompletado del buscador (RV-6.3).
 * Se siembra desde un release de IMGT/HLA y es actualizable sin migración.
 */
export interface RV_ALELO_REFERENCIAAttributes {
	id: number
	locus: string
	/** Campo 1: '02' */
	grupo: string
	/** Campo 2: '01'. NULL = baja resolución */
	proteina?: string | null
	/** 'A*02:01' */
	nombre_completo: string
	version_imgt?: string | null
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_ALELO_REFERENCIAPk = "id"
export type RV_ALELO_REFERENCIAId = RV_ALELO_REFERENCIA[RV_ALELO_REFERENCIAPk]
export type RV_ALELO_REFERENCIAOptionalAttributes =
	| "id"
	| "proteina"
	| "version_imgt"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_ALELO_REFERENCIACreationAttributes = Optional<
	RV_ALELO_REFERENCIAAttributes,
	RV_ALELO_REFERENCIAOptionalAttributes
>

export class RV_ALELO_REFERENCIA
	extends Model<RV_ALELO_REFERENCIAAttributes, RV_ALELO_REFERENCIACreationAttributes>
	implements RV_ALELO_REFERENCIAAttributes
{
	declare id: number
	declare locus: string
	declare grupo: string
	declare proteina: string | null
	declare nombre_completo: string
	declare version_imgt: string | null
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_ALELO_REFERENCIA {
		return RV_ALELO_REFERENCIA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				locus: { type: DataTypes.STRING(10), allowNull: false },
				grupo: { type: DataTypes.STRING(6), allowNull: false },
				proteina: { type: DataTypes.STRING(6), allowNull: true },
				nombre_completo: { type: DataTypes.STRING(50), allowNull: false },
				version_imgt: { type: DataTypes.STRING(20), allowNull: true },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_alelo_referencia",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_ALELO_REFERENCIA
