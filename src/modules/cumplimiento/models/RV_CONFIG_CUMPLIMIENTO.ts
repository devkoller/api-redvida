import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type TipoConfigCumplimiento = "texto" | "numero" | "booleano" | "json"
export type GrupoConfigCumplimiento =
	| "regimen"
	| "responsable"
	| "autoridad"
	| "plazos"
	| "federacion"
	| "retencion"

/**
 * Parámetros del régimen de protección de datos aplicable.
 *
 * Existe para que la elección entre LFPDPPP y LGPDPPSO —y la identidad del
 * responsable, y la autoridad, y los plazos legales— sea **configuración** y no
 * código. El sistema implementa la obligación más estricta de cada tema; lo que
 * difiere entre regímenes se resuelve actualizando filas.
 *
 * No es `rv_cms_config`: aquello lo edita el capturista del sitio, esto tiene
 * efectos legales.
 *
 * `confirmado = false` marca un valor provisional. La API no debe tratarlo como
 * definitivo y el panel debe mostrarlo como advertencia.
 */
export interface RV_CONFIG_CUMPLIMIENTOAttributes {
	id: number
	clave: string
	valor?: string | null
	tipo: TipoConfigCumplimiento
	grupo: GrupoConfigCumplimiento
	descripcion?: string | null
	fundamento_legal?: string | null
	confirmado: boolean
	vigente_desde: Date
	vigente_hasta?: Date | null
	actualizado_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CONFIG_CUMPLIMIENTOPk = "id"
export type RV_CONFIG_CUMPLIMIENTOId = RV_CONFIG_CUMPLIMIENTO[RV_CONFIG_CUMPLIMIENTOPk]
export type RV_CONFIG_CUMPLIMIENTOOptionalAttributes =
	| "id"
	| "valor"
	| "tipo"
	| "grupo"
	| "descripcion"
	| "fundamento_legal"
	| "confirmado"
	| "vigente_desde"
	| "vigente_hasta"
	| "actualizado_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CONFIG_CUMPLIMIENTOCreationAttributes = Optional<
	RV_CONFIG_CUMPLIMIENTOAttributes,
	RV_CONFIG_CUMPLIMIENTOOptionalAttributes
>

export class RV_CONFIG_CUMPLIMIENTO
	extends Model<RV_CONFIG_CUMPLIMIENTOAttributes, RV_CONFIG_CUMPLIMIENTOCreationAttributes>
	implements RV_CONFIG_CUMPLIMIENTOAttributes
{
	declare id: number
	declare clave: string
	declare valor: string | null
	declare tipo: TipoConfigCumplimiento
	declare grupo: GrupoConfigCumplimiento
	declare descripcion: string | null
	declare fundamento_legal: string | null
	declare confirmado: boolean
	declare vigente_desde: Date
	declare vigente_hasta: Date | null
	declare actualizado_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CONFIG_CUMPLIMIENTO {
		return RV_CONFIG_CUMPLIMIENTO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(80), allowNull: false },
				valor: { type: DataTypes.TEXT, allowNull: true },
				tipo: { type: DataTypes.STRING(15), allowNull: false, defaultValue: "texto" },
				grupo: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "general" },
				descripcion: { type: DataTypes.STRING(500), allowNull: true },
				fundamento_legal: { type: DataTypes.STRING(500), allowNull: true },
				confirmado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				vigente_desde: {
					type: DataTypes.DATE,
					allowNull: false,
					defaultValue: DataTypes.NOW,
				},
				vigente_hasta: { type: DataTypes.DATE, allowNull: true },
				actualizado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_config_cumplimiento",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CONFIG_CUMPLIMIENTO.belongsTo(db.RV_USUARIO, {
			foreignKey: "actualizado_por",
			as: "actualizadoPor",
		})
	}
}

export default RV_CONFIG_CUMPLIMIENTO
