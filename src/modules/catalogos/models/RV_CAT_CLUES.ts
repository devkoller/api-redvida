import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Clave Única de Establecimientos de Salud (11 caracteres).
 *
 * Se incorpora por la alineación con NOM-024 (§3.2 del plan): los
 * establecimientos se identifican con la clave sectorial, no con un id propio.
 * `rv_muestra.clues_toma` referencia la columna `clues`, no el `id`.
 */
export interface RV_CAT_CLUESAttributes {
	id: number
	clues: string
	nombre: string
	institucion?: string | null
	estado_id?: number | null
	municipio_id?: number | null
	/** Habilitado para toma de muestra bucal */
	es_centro_toma: boolean
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_CLUESPk = "id"
export type RV_CAT_CLUESId = RV_CAT_CLUES[RV_CAT_CLUESPk]
export type RV_CAT_CLUESOptionalAttributes =
	| "id"
	| "institucion"
	| "estado_id"
	| "municipio_id"
	| "es_centro_toma"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_CLUESCreationAttributes = Optional<
	RV_CAT_CLUESAttributes,
	RV_CAT_CLUESOptionalAttributes
>

export class RV_CAT_CLUES
	extends Model<RV_CAT_CLUESAttributes, RV_CAT_CLUESCreationAttributes>
	implements RV_CAT_CLUESAttributes
{
	declare id: number
	declare clues: string
	declare nombre: string
	declare institucion: string | null
	declare estado_id: number | null
	declare municipio_id: number | null
	declare es_centro_toma: boolean
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_CLUES {
		return RV_CAT_CLUES.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				// Excepción deliberada: aquí la unicidad SÍ es total en el DDL
				// (CONSTRAINT ux_rv_cat_clues), porque una FK necesita respaldo de
				// una restricción única real y SQL Server no acepta índices
				// parciales como destino. Aun así no se declara `unique` aquí para
				// que ninguna migración generada intente recrearla.
				clues: { type: DataTypes.STRING(11), allowNull: false },
				nombre: { type: DataTypes.STRING(255), allowNull: false },
				institucion: { type: DataTypes.STRING(100), allowNull: true },
				estado_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cat_estado", key: "id" },
				},
				municipio_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cat_municipio", key: "id" },
				},
				es_centro_toma: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cat_clues",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CAT_CLUES.belongsTo(db.RV_CAT_ESTADO, { foreignKey: "estado_id", as: "estado" })
		RV_CAT_CLUES.belongsTo(db.RV_CAT_MUNICIPIO, { foreignKey: "municipio_id", as: "municipio" })
	}
}

export default RV_CAT_CLUES
