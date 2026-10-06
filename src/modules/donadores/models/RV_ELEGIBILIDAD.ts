import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

export type ResultadoElegibilidad = "apto" | "no_apto_temporal" | "no_apto_permanente"

/**
 * Evaluación de elegibilidad para donación de CMH.
 *
 * **Histórico: nunca se sobrescribe.** Cada evaluación inserta una fila nueva
 * y la vigente es la de `createdAt` más reciente por donador. Guardar el
 * histórico es lo que permite explicar meses después por qué una persona quedó
 * diferida, con las respuestas exactas que dio y la versión del cuestionario
 * que contestó.
 */
export interface RV_ELEGIBILIDADAttributes {
	id: string
	donador_id: number
	respuestas: object
	resultado: ResultadoElegibilidad
	motivos: object
	/** Solo para `no_apto_temporal`; el DDL lo exige por CHECK */
	bloqueado_hasta?: string | null
	version_cuestionario: string
	clues_evaluacion?: string | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_ELEGIBILIDADPk = "id"
export type RV_ELEGIBILIDADId = RV_ELEGIBILIDAD[RV_ELEGIBILIDADPk]
export type RV_ELEGIBILIDADOptionalAttributes =
	| "id"
	| "motivos"
	| "bloqueado_hasta"
	| "clues_evaluacion"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_ELEGIBILIDADCreationAttributes = Optional<
	RV_ELEGIBILIDADAttributes,
	RV_ELEGIBILIDADOptionalAttributes
>

export class RV_ELEGIBILIDAD
	extends Model<RV_ELEGIBILIDADAttributes, RV_ELEGIBILIDADCreationAttributes>
	implements RV_ELEGIBILIDADAttributes
{
	declare id: string
	declare donador_id: number
	declare respuestas: object
	declare resultado: ResultadoElegibilidad
	declare motivos: object
	declare bloqueado_hasta: string | null
	declare version_cuestionario: string
	declare clues_evaluacion: string | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_ELEGIBILIDAD {
		return RV_ELEGIBILIDAD.init(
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
				respuestas: columnaJson("respuestas", { allowNull: false }),
				resultado: { type: DataTypes.STRING(25), allowNull: false },
				motivos: columnaJson("motivos", { allowNull: false, defaultValue: [] }),
				bloqueado_hasta: { type: DataTypes.DATEONLY, allowNull: true },
				version_cuestionario: { type: DataTypes.STRING(20), allowNull: false },
				clues_evaluacion: { type: DataTypes.STRING(11), allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_elegibilidad",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_ELEGIBILIDAD.belongsTo(db.RV_DONADOR, { foreignKey: "donador_id", as: "donador" })
	}
}

export default RV_ELEGIBILIDAD
