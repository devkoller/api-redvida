import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Loci HLA evaluados por el motor de compatibilidad.
 *
 * Los flags `requerido_*` definen qué loci entran en cada criterio:
 * 8/8 = A, B, C, DRB1 · 10/10 = + DQB1 · 12/12 = + DPB1.
 * Tenerlos como dato y no como constante en código permite ajustar el criterio
 * tras la validación clínica sin redesplegar.
 */
export interface RV_CAT_LOCUS_HLAAttributes {
	id: number
	clave: string
	nombre: string
	/** 1 = clase I, 2 = clase II */
	clase: number
	requerido_8_8: boolean
	requerido_10_10: boolean
	requerido_12_12: boolean
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_LOCUS_HLAPk = "id"
export type RV_CAT_LOCUS_HLAId = RV_CAT_LOCUS_HLA[RV_CAT_LOCUS_HLAPk]
export type RV_CAT_LOCUS_HLAOptionalAttributes =
	| "id"
	| "requerido_8_8"
	| "requerido_10_10"
	| "requerido_12_12"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_LOCUS_HLACreationAttributes = Optional<
	RV_CAT_LOCUS_HLAAttributes,
	RV_CAT_LOCUS_HLAOptionalAttributes
>

export class RV_CAT_LOCUS_HLA
	extends Model<RV_CAT_LOCUS_HLAAttributes, RV_CAT_LOCUS_HLACreationAttributes>
	implements RV_CAT_LOCUS_HLAAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare clase: number
	declare requerido_8_8: boolean
	declare requerido_10_10: boolean
	declare requerido_12_12: boolean
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_LOCUS_HLA {
		return RV_CAT_LOCUS_HLA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(10), allowNull: false },
				nombre: { type: DataTypes.STRING(50), allowNull: false },
				clase: { type: DataTypes.SMALLINT, allowNull: false },
				requerido_8_8: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				requerido_10_10: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				requerido_12_12: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_locus_hla",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CAT_LOCUS_HLA
