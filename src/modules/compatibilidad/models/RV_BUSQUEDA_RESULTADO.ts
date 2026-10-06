import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

/**
 * Qué donadores se mostraron en cada búsqueda.
 *
 * Persistir los resultados permite responder la pregunta que importa en una
 * auditoría —"¿a qué donadores tuvo acceso este usuario?"— y no solo "¿cuántos
 * resultados obtuvo?".
 *
 * `codigo_registro` va sin FK a propósito: es una foto histórica de lo que se
 * mostró ese día, no un vínculo vivo.
 */
export interface RV_BUSQUEDA_RESULTADOAttributes {
	id: string
	busqueda_id: string
	codigo_registro: string
	puntaje: number
	/** '10/10', '9/10' */
	grado: string
	/** Match por locus + detalle de cada mismatch */
	detalle: object
	/** TRUE si el match se calculó a baja resolución: exige retipificación */
	requiere_confirmacion: boolean
	posicion: number
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_BUSQUEDA_RESULTADOPk = "id"
export type RV_BUSQUEDA_RESULTADOId = RV_BUSQUEDA_RESULTADO[RV_BUSQUEDA_RESULTADOPk]
export type RV_BUSQUEDA_RESULTADOOptionalAttributes =
	| "id"
	| "requiere_confirmacion"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_BUSQUEDA_RESULTADOCreationAttributes = Optional<
	RV_BUSQUEDA_RESULTADOAttributes,
	RV_BUSQUEDA_RESULTADOOptionalAttributes
>

export class RV_BUSQUEDA_RESULTADO
	extends Model<RV_BUSQUEDA_RESULTADOAttributes, RV_BUSQUEDA_RESULTADOCreationAttributes>
	implements RV_BUSQUEDA_RESULTADOAttributes
{
	declare id: string
	declare busqueda_id: string
	declare codigo_registro: string
	declare puntaje: number
	declare grado: string
	declare detalle: object
	declare requiere_confirmacion: boolean
	declare posicion: number
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_BUSQUEDA_RESULTADO {
		return RV_BUSQUEDA_RESULTADO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				busqueda_id: {
					type: DataTypes.BIGINT,
					allowNull: false,
					references: { model: "rv_busqueda", key: "id" },
				},
				codigo_registro: { type: DataTypes.STRING(20), allowNull: false },
				puntaje: { type: DataTypes.SMALLINT, allowNull: false },
				grado: { type: DataTypes.STRING(10), allowNull: false },
				detalle: columnaJson("detalle", { allowNull: false }),
				requiere_confirmacion: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
				posicion: { type: DataTypes.SMALLINT, allowNull: false },
			},
			{
				sequelize,
				tableName: "rv_busqueda_resultado",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_BUSQUEDA_RESULTADO.belongsTo(db.RV_BUSQUEDA, {
			foreignKey: "busqueda_id",
			as: "busqueda",
		})
	}
}

export default RV_BUSQUEDA_RESULTADO
