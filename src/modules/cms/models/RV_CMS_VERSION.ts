import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

export type EstadoVersionCms = "publicado" | "archivado"

/**
 * Snapshot publicado de una página. **El contenido es inmutable.**
 *
 * `fn_cms_version_inmutable()` impide modificar `contenido_json` una vez
 * publicada (sí permite archivarla). Es lo que hace que el sitio público sea
 * cacheable sin riesgo: lo que se sirvió ayer es exactamente lo que sigue
 * guardado.
 */
export interface RV_CMS_VERSIONAttributes {
	id: number
	pagina_id: number
	numero_version: number
	/** Snapshot completo de los bloques de la página */
	contenido_json: object
	estado: EstadoVersionCms
	comentario?: string | null
	publicado_por?: number | null
	fecha_publicacion: Date
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CMS_VERSIONPk = "id"
export type RV_CMS_VERSIONId = RV_CMS_VERSION[RV_CMS_VERSIONPk]
export type RV_CMS_VERSIONOptionalAttributes =
	| "id"
	| "estado"
	| "comentario"
	| "publicado_por"
	| "fecha_publicacion"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CMS_VERSIONCreationAttributes = Optional<
	RV_CMS_VERSIONAttributes,
	RV_CMS_VERSIONOptionalAttributes
>

export class RV_CMS_VERSION
	extends Model<RV_CMS_VERSIONAttributes, RV_CMS_VERSIONCreationAttributes>
	implements RV_CMS_VERSIONAttributes
{
	declare id: number
	declare pagina_id: number
	declare numero_version: number
	declare contenido_json: object
	declare estado: EstadoVersionCms
	declare comentario: string | null
	declare publicado_por: number | null
	declare fecha_publicacion: Date
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CMS_VERSION {
		return RV_CMS_VERSION.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				pagina_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_cms_pagina", key: "id" },
				},
				numero_version: { type: DataTypes.INTEGER, allowNull: false },
				contenido_json: columnaJson("contenido_json", { allowNull: false }),
				estado: {
					type: DataTypes.STRING(15),
					allowNull: false,
					defaultValue: "publicado",
				},
				comentario: { type: DataTypes.STRING(255), allowNull: true },
				publicado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
				fecha_publicacion: {
					type: DataTypes.DATE,
					allowNull: false,
					defaultValue: DataTypes.NOW,
				},
			},
			{
				sequelize,
				tableName: "rv_cms_version",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CMS_VERSION.belongsTo(db.RV_CMS_PAGINA, { foreignKey: "pagina_id", as: "pagina" })
		RV_CMS_VERSION.belongsTo(db.RV_USUARIO, {
			foreignKey: "publicado_por",
			as: "publicadoPor",
		})
	}
}

export default RV_CMS_VERSION
