import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson, TIPO_IP } from "@/config/db/columnas"

export type CriterioBusqueda = "8/8" | "10/10" | "12/12"

/**
 * Auditoría de búsquedas de compatibilidad.
 *
 * Toda búsqueda queda registrada: el HLA de un paciente es dato clínico
 * sensible y hay que poder responder quién buscó qué y cuándo.
 */
export interface RV_BUSQUEDAAttributes {
	id: string
	/** NULL en registros anonimizados por la rutina de retención */
	usuario_id: number | null
	/** Folio interno del caso clínico, opcional */
	referencia_caso?: string | null
	/** `{ "A": ["02:01","11:01"], "B": [...] }` */
	hla_paciente: object
	criterio: CriterioBusqueda
	puntaje_minimo: number
	total_resultados: number
	mejor_grado?: number | null
	duracion_ms?: number | null
	ip?: string | null
	anonimizada_en?: Date | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_BUSQUEDAPk = "id"
export type RV_BUSQUEDAId = RV_BUSQUEDA[RV_BUSQUEDAPk]
export type RV_BUSQUEDAOptionalAttributes =
	| "id"
	| "referencia_caso"
	| "puntaje_minimo"
	| "total_resultados"
	| "mejor_grado"
	| "duracion_ms"
	| "ip"
	| "anonimizada_en"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_BUSQUEDACreationAttributes = Optional<
	RV_BUSQUEDAAttributes,
	RV_BUSQUEDAOptionalAttributes
>

export class RV_BUSQUEDA
	extends Model<RV_BUSQUEDAAttributes, RV_BUSQUEDACreationAttributes>
	implements RV_BUSQUEDAAttributes
{
	declare id: string
	declare usuario_id: number | null
	declare referencia_caso: string | null
	declare hla_paciente: object
	declare criterio: CriterioBusqueda
	declare puntaje_minimo: number
	declare total_resultados: number
	declare mejor_grado: number | null
	declare duracion_ms: number | null
	declare ip: string | null
	declare anonimizada_en: Date | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_BUSQUEDA {
		return RV_BUSQUEDA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				usuario_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
				referencia_caso: { type: DataTypes.STRING(50), allowNull: true },
				hla_paciente: columnaJson("hla_paciente", { allowNull: false }),
				criterio: { type: DataTypes.STRING(10), allowNull: false },
				puntaje_minimo: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
				total_resultados: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				mejor_grado: { type: DataTypes.SMALLINT, allowNull: true },
				duracion_ms: { type: DataTypes.INTEGER, allowNull: true },
				ip: { type: TIPO_IP, allowNull: true },
				anonimizada_en: { type: DataTypes.DATE, allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_busqueda",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_BUSQUEDA.belongsTo(db.RV_USUARIO, { foreignKey: "usuario_id", as: "usuario" })
		RV_BUSQUEDA.hasMany(db.RV_BUSQUEDA_RESULTADO, {
			foreignKey: "busqueda_id",
			as: "resultados",
		})
	}
}

export default RV_BUSQUEDA
