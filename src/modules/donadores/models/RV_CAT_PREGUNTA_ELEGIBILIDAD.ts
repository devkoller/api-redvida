import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type TipoReglaElegibilidad = "permanente" | "temporal"

/**
 * Pregunta del cuestionario de elegibilidad y su regla de descarte o
 * diferimiento. Sustituye a `PREGUNTAS_ELEGIBILIDAD` / `DESCARTE_PERMANENTE` /
 * `DIFERIMIENTO_TEMPORAL`, que vivían hardcodeadas en
 * `services/elegibilidad.rules.ts` (ver `migrations/013_...sql`).
 *
 * `tipo_regla` decide qué otros campos aplican, y el CHECK de la base
 * (`ck_rv_pregunta_elegibilidad_regla`) lo hace cumplir:
 * - `permanente` → `descripcion_descarte` obligatorio, sin periodo.
 * - `temporal`   → `periodo_meses` o `periodo_dias` (uno solo), sin descarte.
 */
export interface RV_CAT_PREGUNTA_ELEGIBILIDADAttributes {
	id: number
	clave: string
	texto: string
	seccion: string
	tipo_regla: TipoReglaElegibilidad
	descripcion_descarte?: string | null
	periodo_meses?: number | null
	periodo_dias?: number | null
	por_confirmar: boolean
	orden: number
	activo: boolean
	actualizado_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_PREGUNTA_ELEGIBILIDADPk = "id"
export type RV_CAT_PREGUNTA_ELEGIBILIDADId =
	RV_CAT_PREGUNTA_ELEGIBILIDAD[RV_CAT_PREGUNTA_ELEGIBILIDADPk]
export type RV_CAT_PREGUNTA_ELEGIBILIDADOptionalAttributes =
	| "id"
	| "descripcion_descarte"
	| "periodo_meses"
	| "periodo_dias"
	| "por_confirmar"
	| "orden"
	| "activo"
	| "actualizado_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_PREGUNTA_ELEGIBILIDADCreationAttributes = Optional<
	RV_CAT_PREGUNTA_ELEGIBILIDADAttributes,
	RV_CAT_PREGUNTA_ELEGIBILIDADOptionalAttributes
>

export class RV_CAT_PREGUNTA_ELEGIBILIDAD
	extends Model<
		RV_CAT_PREGUNTA_ELEGIBILIDADAttributes,
		RV_CAT_PREGUNTA_ELEGIBILIDADCreationAttributes
	>
	implements RV_CAT_PREGUNTA_ELEGIBILIDADAttributes
{
	declare id: number
	declare clave: string
	declare texto: string
	declare seccion: string
	declare tipo_regla: TipoReglaElegibilidad
	declare descripcion_descarte: string | null
	declare periodo_meses: number | null
	declare periodo_dias: number | null
	declare por_confirmar: boolean
	declare orden: number
	declare activo: boolean
	declare actualizado_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_PREGUNTA_ELEGIBILIDAD {
		return RV_CAT_PREGUNTA_ELEGIBILIDAD.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(50), allowNull: false },
				texto: { type: DataTypes.STRING(500), allowNull: false },
				seccion: { type: DataTypes.STRING(100), allowNull: false },
				tipo_regla: { type: DataTypes.STRING(15), allowNull: false },
				descripcion_descarte: { type: DataTypes.STRING(255), allowNull: true },
				periodo_meses: { type: DataTypes.INTEGER, allowNull: true },
				periodo_dias: { type: DataTypes.INTEGER, allowNull: true },
				por_confirmar: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				actualizado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_cat_pregunta_elegibilidad",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CAT_PREGUNTA_ELEGIBILIDAD.belongsTo(db.RV_USUARIO, {
			foreignKey: "actualizado_por",
			as: "actualizadoPor",
		})
	}
}

export default RV_CAT_PREGUNTA_ELEGIBILIDAD
