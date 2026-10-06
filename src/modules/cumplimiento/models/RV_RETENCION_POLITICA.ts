import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type AccionRetencion = "bloquear" | "suprimir" | "anonimizar"

/**
 * Política de conservación por entidad.
 *
 * La ejecuta una rutina programada que, al vencer el periodo, aplica
 * `accion_al_vencer` y deja constancia en `rv_auditoria` de cada supresión
 * automática. `fundamento_legal` es lo que hace defendible el periodo elegido.
 */
export interface RV_RETENCION_POLITICAAttributes {
	id: number
	/** Nombre de tabla o concepto */
	entidad: string
	descripcion: string
	periodo_meses: number
	accion_al_vencer: AccionRetencion
	fundamento_legal?: string | null
	activo: boolean
	ultima_ejecucion?: Date | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_RETENCION_POLITICAPk = "id"
export type RV_RETENCION_POLITICAId = RV_RETENCION_POLITICA[RV_RETENCION_POLITICAPk]
export type RV_RETENCION_POLITICAOptionalAttributes =
	| "id"
	| "fundamento_legal"
	| "activo"
	| "ultima_ejecucion"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_RETENCION_POLITICACreationAttributes = Optional<
	RV_RETENCION_POLITICAAttributes,
	RV_RETENCION_POLITICAOptionalAttributes
>

export class RV_RETENCION_POLITICA
	extends Model<RV_RETENCION_POLITICAAttributes, RV_RETENCION_POLITICACreationAttributes>
	implements RV_RETENCION_POLITICAAttributes
{
	declare id: number
	declare entidad: string
	declare descripcion: string
	declare periodo_meses: number
	declare accion_al_vencer: AccionRetencion
	declare fundamento_legal: string | null
	declare activo: boolean
	declare ultima_ejecucion: Date | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_RETENCION_POLITICA {
		return RV_RETENCION_POLITICA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				entidad: { type: DataTypes.STRING(100), allowNull: false },
				descripcion: { type: DataTypes.STRING(255), allowNull: false },
				periodo_meses: { type: DataTypes.INTEGER, allowNull: false },
				accion_al_vencer: { type: DataTypes.STRING(15), allowNull: false },
				fundamento_legal: { type: DataTypes.STRING(255), allowNull: true },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				ultima_ejecucion: { type: DataTypes.DATE, allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_retencion_politica",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_RETENCION_POLITICA
