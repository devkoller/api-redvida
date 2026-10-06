import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type TipoConfigCms = "texto" | "numero" | "booleano" | "json" | "imagen" | "url"

/**
 * Ajustes globales clave-valor: datos de contacto institucional, redes
 * sociales y textos que aparecen en varias páginas.
 *
 * `editable = FALSE` protege las claves que el sistema necesita y que un
 * capturista no debería poder borrar desde el panel.
 */
export interface RV_CMS_CONFIGAttributes {
	id: number
	clave: string
	valor?: string | null
	tipo: TipoConfigCms
	/** 'contacto', 'redes', 'general' */
	grupo: string
	descripcion?: string | null
	editable: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CMS_CONFIGPk = "id"
export type RV_CMS_CONFIGId = RV_CMS_CONFIG[RV_CMS_CONFIGPk]
export type RV_CMS_CONFIGOptionalAttributes =
	| "id"
	| "valor"
	| "tipo"
	| "grupo"
	| "descripcion"
	| "editable"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CMS_CONFIGCreationAttributes = Optional<
	RV_CMS_CONFIGAttributes,
	RV_CMS_CONFIGOptionalAttributes
>

export class RV_CMS_CONFIG
	extends Model<RV_CMS_CONFIGAttributes, RV_CMS_CONFIGCreationAttributes>
	implements RV_CMS_CONFIGAttributes
{
	declare id: number
	declare clave: string
	declare valor: string | null
	declare tipo: TipoConfigCms
	declare grupo: string
	declare descripcion: string | null
	declare editable: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CMS_CONFIG {
		return RV_CMS_CONFIG.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(100), allowNull: false },
				valor: { type: DataTypes.TEXT, allowNull: true },
				tipo: { type: DataTypes.STRING(15), allowNull: false, defaultValue: "texto" },
				grupo: { type: DataTypes.STRING(50), allowNull: false, defaultValue: "general" },
				descripcion: { type: DataTypes.STRING(255), allowNull: true },
				editable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cms_config",
				timestamps: true,
				paranoid: true,
			},
		)
	}
}

export default RV_CMS_CONFIG
