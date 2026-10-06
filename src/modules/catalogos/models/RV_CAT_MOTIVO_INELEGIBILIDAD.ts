import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type TipoInelegibilidad = "permanente" | "temporal"

/**
 * Catálogo de motivos por los que un donador no es apto.
 *
 * `periodo_dias` solo aplica a los temporales y el DDL lo exige por CHECK:
 * un motivo temporal sin periodo sería un diferimiento sin fecha de término.
 * Las reglas que deciden qué motivo dispara qué respuesta viven en un archivo
 * declarativo versionado, no aquí (ver README de `sql/`).
 */
export interface RV_CAT_MOTIVO_INELEGIBILIDADAttributes {
	id: number
	/** 'cancer_hematologico' */
	clave: string
	descripcion: string
	tipo: TipoInelegibilidad
	periodo_dias?: number | null
	requiere_fecha: boolean
	orden: number
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_MOTIVO_INELEGIBILIDADPk = "id"
export type RV_CAT_MOTIVO_INELEGIBILIDADId =
	RV_CAT_MOTIVO_INELEGIBILIDAD[RV_CAT_MOTIVO_INELEGIBILIDADPk]
export type RV_CAT_MOTIVO_INELEGIBILIDADOptionalAttributes =
	| "id"
	| "periodo_dias"
	| "requiere_fecha"
	| "orden"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_MOTIVO_INELEGIBILIDADCreationAttributes = Optional<
	RV_CAT_MOTIVO_INELEGIBILIDADAttributes,
	RV_CAT_MOTIVO_INELEGIBILIDADOptionalAttributes
>

export class RV_CAT_MOTIVO_INELEGIBILIDAD
	extends Model<
		RV_CAT_MOTIVO_INELEGIBILIDADAttributes,
		RV_CAT_MOTIVO_INELEGIBILIDADCreationAttributes
	>
	implements RV_CAT_MOTIVO_INELEGIBILIDADAttributes
{
	declare id: number
	declare clave: string
	declare descripcion: string
	declare tipo: TipoInelegibilidad
	declare periodo_dias: number | null
	declare requiere_fecha: boolean
	declare orden: number
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_MOTIVO_INELEGIBILIDAD {
		return RV_CAT_MOTIVO_INELEGIBILIDAD.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(50), allowNull: false },
				descripcion: { type: DataTypes.STRING(255), allowNull: false },
				tipo: { type: DataTypes.STRING(20), allowNull: false },
				periodo_dias: { type: DataTypes.INTEGER, allowNull: true },
				requiere_fecha: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_motivo_inelegibilidad",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CAT_MOTIVO_INELEGIBILIDAD
