import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

/**
 * Biblioteca de imágenes del CMS.
 *
 * `texto_alt` es NOT NULL con CHECK de longitud mínima **a propósito**: si
 * fuera opcional, en tres meses la mitad de las imágenes no lo tendría y el
 * sitio perdería la conformidad WCAG AA que se certifica en el Sprint 8. La
 * restricción va en la base, no en la buena voluntad del capturista.
 *
 * `mime_type` debe validarse leyendo los *magic bytes* del archivo, nunca la
 * extensión ni el `Content-Type` que manda el cliente. El CHECK solo limita el
 * conjunto permitido.
 */
export interface RV_CMS_MEDIAAttributes {
	id: number
	nombre_archivo: string
	nombre_original?: string | null
	ruta: string
	mime_type: string
	tamano_bytes: string
	ancho?: number | null
	alto?: number | null
	/** SHA-256: evita duplicados */
	hash_archivo: string
	/** Obligatorio — requisito WCAG */
	texto_alt: string
	/** `{ "thumb": "...", "medium": "..." }` */
	derivados: object
	subido_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CMS_MEDIAPk = "id"
export type RV_CMS_MEDIAId = RV_CMS_MEDIA[RV_CMS_MEDIAPk]
export type RV_CMS_MEDIAOptionalAttributes =
	| "id"
	| "nombre_original"
	| "ancho"
	| "alto"
	| "derivados"
	| "subido_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CMS_MEDIACreationAttributes = Optional<
	RV_CMS_MEDIAAttributes,
	RV_CMS_MEDIAOptionalAttributes
>

export class RV_CMS_MEDIA
	extends Model<RV_CMS_MEDIAAttributes, RV_CMS_MEDIACreationAttributes>
	implements RV_CMS_MEDIAAttributes
{
	declare id: number
	declare nombre_archivo: string
	declare nombre_original: string | null
	declare ruta: string
	declare mime_type: string
	declare tamano_bytes: string
	declare ancho: number | null
	declare alto: number | null
	declare hash_archivo: string
	declare texto_alt: string
	declare derivados: object
	declare subido_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CMS_MEDIA {
		return RV_CMS_MEDIA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				nombre_archivo: { type: DataTypes.STRING(255), allowNull: false },
				nombre_original: { type: DataTypes.STRING(255), allowNull: true },
				ruta: { type: DataTypes.STRING(500), allowNull: false },
				mime_type: { type: DataTypes.STRING(50), allowNull: false },
				tamano_bytes: { type: DataTypes.BIGINT, allowNull: false },
				ancho: { type: DataTypes.INTEGER, allowNull: true },
				alto: { type: DataTypes.INTEGER, allowNull: true },
				hash_archivo: { type: DataTypes.STRING(64), allowNull: false },
				texto_alt: { type: DataTypes.STRING(255), allowNull: false },
				derivados: columnaJson("derivados", { allowNull: false, defaultValue: {} }),
				subido_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_cms_media",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CMS_MEDIA.belongsTo(db.RV_USUARIO, { foreignKey: "subido_por", as: "subidoPor" })
	}
}

export default RV_CMS_MEDIA
