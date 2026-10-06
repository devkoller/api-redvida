import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Página del sitio autoadministrable.
 *
 * `version_publicada_id` apunta al snapshot que lee el sitio público. Los
 * bloques en edición viven en `rv_cms_bloque` y **el sitio público nunca los
 * lee**: una edición a medias no puede romper el sitio en vivo, y volver a una
 * versión anterior es cambiar este id.
 */
export interface RV_CMS_PAGINAAttributes {
	id: number
	slug: string
	titulo: string
	meta_descripcion?: string | null
	og_imagen_id?: number | null
	version_publicada_id?: number | null
	/** FALSE en páginas del sistema cuyo contenido tiene efectos legales */
	editable: boolean
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CMS_PAGINAPk = "id"
export type RV_CMS_PAGINAId = RV_CMS_PAGINA[RV_CMS_PAGINAPk]
export type RV_CMS_PAGINAOptionalAttributes =
	| "id"
	| "meta_descripcion"
	| "og_imagen_id"
	| "version_publicada_id"
	| "editable"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CMS_PAGINACreationAttributes = Optional<
	RV_CMS_PAGINAAttributes,
	RV_CMS_PAGINAOptionalAttributes
>

export class RV_CMS_PAGINA
	extends Model<RV_CMS_PAGINAAttributes, RV_CMS_PAGINACreationAttributes>
	implements RV_CMS_PAGINAAttributes
{
	declare id: number
	declare slug: string
	declare titulo: string
	declare meta_descripcion: string | null
	declare og_imagen_id: number | null
	declare version_publicada_id: number | null
	declare editable: boolean
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CMS_PAGINA {
		return RV_CMS_PAGINA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				slug: { type: DataTypes.STRING(100), allowNull: false },
				titulo: { type: DataTypes.STRING(200), allowNull: false },
				meta_descripcion: { type: DataTypes.STRING(300), allowNull: true },
				og_imagen_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cms_media", key: "id" },
				},
				version_publicada_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cms_version", key: "id" },
				},
				editable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_cms_pagina",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CMS_PAGINA.belongsTo(db.RV_CMS_MEDIA, { foreignKey: "og_imagen_id", as: "ogImagen" })
		RV_CMS_PAGINA.belongsTo(db.RV_CMS_VERSION, {
			foreignKey: "version_publicada_id",
			as: "versionPublicada",
		})
		RV_CMS_PAGINA.hasMany(db.RV_CMS_BLOQUE, { foreignKey: "pagina_id", as: "bloques" })
		RV_CMS_PAGINA.hasMany(db.RV_CMS_VERSION, { foreignKey: "pagina_id", as: "versiones" })
	}
}

export default RV_CMS_PAGINA
