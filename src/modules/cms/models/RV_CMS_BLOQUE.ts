import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

export type TipoBloqueCms =
	| "hero"
	| "texto"
	| "texto_imagen"
	| "estadisticas"
	| "timeline"
	| "tarjetas"
	| "testimonios"
	| "faq"
	| "cta"
	| "galeria"
	| "html"
	| "manifiesto"
	| "texto_apartados"
	| "lista"
	| "cierre"

/**
 * Bloque de contenido en edición (borrador).
 *
 * `contenido` sigue un esquema por `tipo`, validado con el **mismo esquema zod
 * en backend y en el formulario del panel**. Un bloque cuyo contenido no valida
 * no se guarda: así el snapshot publicado nunca puede contener un bloque
 * malformado.
 *
 * El tipo `html` permite HTML arbitrario y es el vector de XSS más directo del
 * CMS: queda restringido al rol `admin` y su contenido se sanitiza **en el
 * servidor** con lista blanca antes de guardarse.
 */
export interface RV_CMS_BLOQUEAttributes {
	id: number
	pagina_id: number
	tipo: TipoBloqueCms
	orden: number
	contenido: object
	/** Ocultar sin borrar */
	visible: boolean
	actualizado_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CMS_BLOQUEPk = "id"
export type RV_CMS_BLOQUEId = RV_CMS_BLOQUE[RV_CMS_BLOQUEPk]
export type RV_CMS_BLOQUEOptionalAttributes =
	| "id"
	| "orden"
	| "contenido"
	| "visible"
	| "actualizado_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CMS_BLOQUECreationAttributes = Optional<
	RV_CMS_BLOQUEAttributes,
	RV_CMS_BLOQUEOptionalAttributes
>

export class RV_CMS_BLOQUE
	extends Model<RV_CMS_BLOQUEAttributes, RV_CMS_BLOQUECreationAttributes>
	implements RV_CMS_BLOQUEAttributes
{
	declare id: number
	declare pagina_id: number
	declare tipo: TipoBloqueCms
	declare orden: number
	declare contenido: object
	declare visible: boolean
	declare actualizado_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CMS_BLOQUE {
		return RV_CMS_BLOQUE.init(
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
				tipo: { type: DataTypes.STRING(30), allowNull: false },
				orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				contenido: columnaJson("contenido", { allowNull: false, defaultValue: {} }),
				visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				actualizado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_cms_bloque",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CMS_BLOQUE.belongsTo(db.RV_CMS_PAGINA, { foreignKey: "pagina_id", as: "pagina" })
		RV_CMS_BLOQUE.belongsTo(db.RV_USUARIO, {
			foreignKey: "actualizado_por",
			as: "actualizadoPor",
		})
	}
}

export default RV_CMS_BLOQUE
